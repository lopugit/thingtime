//! The `watch` command streams the macOS change journal, including changes
//! made while nothing was watching, and stops when its input closes.
#![cfg(target_os = "macos")]

use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};
use tempfile::TempDir;

struct Watch {
    child: std::process::Child,
    stdin: Option<std::process::ChildStdin>,
    lines: mpsc::Receiver<Value>,
}

impl Watch {
    fn start(request: Value) -> Self {
        let mut child = Command::new(env!("CARGO_BIN_EXE_commander-indexer"))
            .arg("watch")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("spawn watch");
        let mut stdin = child.stdin.take().expect("stdin");
        writeln!(stdin, "{request}").expect("request");
        stdin.flush().expect("flush");
        let stdout = BufReader::new(child.stdout.take().expect("stdout"));
        let (sender, lines) = mpsc::channel();
        std::thread::spawn(move || {
            for line in stdout.lines() {
                let Ok(line) = line else { break };
                if sender
                    .send(serde_json::from_str(&line).expect("JSON line"))
                    .is_err()
                {
                    break;
                }
            }
        });
        Self {
            child,
            stdin: Some(stdin),
            lines,
        }
    }

    fn next(&self) -> Value {
        self.lines
            .recv_timeout(Duration::from_secs(10))
            .expect("a line within ten seconds")
    }

    /// Collects change events until `until` holds or ten seconds pass.
    fn changes_until(
        &self,
        until: impl Fn(&[(u64, u32, String)]) -> bool,
    ) -> Vec<(u64, u32, String)> {
        let deadline = Instant::now() + Duration::from_secs(10);
        let mut events = Vec::new();
        while Instant::now() < deadline {
            let Ok(line) = self.lines.recv_timeout(Duration::from_millis(100)) else {
                continue;
            };
            assert_eq!(line["event"], "changes");
            for event in line["events"].as_array().expect("events") {
                events.push((
                    event[0].as_u64().expect("id"),
                    event[1].as_u64().expect("flags") as u32,
                    event[2].as_str().expect("path").to_owned(),
                ));
            }
            if until(&events) {
                break;
            }
        }
        events
    }

    fn close(mut self) -> std::process::ExitStatus {
        drop(self.stdin.take());
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            if let Some(status) = self.child.try_wait().expect("wait") {
                return status;
            }
            assert!(
                Instant::now() < deadline,
                "watch did not stop at end of input"
            );
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

#[test]
fn replays_offline_changes_then_streams_live_ones_until_input_closes() {
    let temp = TempDir::new().expect("tempdir");
    let root = std::fs::canonicalize(temp.path()).expect("root");

    // Establish a checkpoint, as Commander does while it runs.
    let first = Watch::start(json!({ "paths": [root], "volumes": [root] }));
    let started = first.next();
    assert_eq!(started["event"], "started");
    assert_eq!(started["replaying"], false);
    let checkpoint = started["currentEventId"].as_u64().expect("event id");
    let volume = &started["volumes"][0];
    assert!(volume["device"].as_u64().unwrap() > 0);
    assert_eq!(volume["uuid"].as_str().map(str::len), Some(36));
    assert!(first.close().success());

    // Commander is closed while this happens.
    let offline = root.join("added-while-closed.txt");
    std::fs::write(&offline, "x").expect("offline change");
    std::thread::sleep(Duration::from_millis(1500));

    let second = Watch::start(json!({
        "paths": [root],
        "since": checkpoint,
        "latencyMs": 10,
    }));
    assert_eq!(second.next()["replaying"], true);
    let offline_path = offline.to_string_lossy().into_owned();
    let replayed = second.changes_until(|events| events.iter().any(|event| event.1 & 0x10 != 0));
    let done = replayed
        .iter()
        .position(|event| event.1 & 0x10 != 0)
        .expect("history ends with a sentinel");
    assert!(
        replayed[..done].iter().any(|event| event.2 == offline_path),
        "{replayed:?}"
    );

    let live = root.join("added-while-open.txt");
    std::fs::write(&live, "x").expect("live change");
    let live_path = live.to_string_lossy().into_owned();
    let streamed = second.changes_until(|events| events.iter().any(|event| event.2 == live_path));
    assert!(streamed.iter().any(|event| event.2 == live_path));
    assert!(streamed.iter().all(|event| event.0 >= checkpoint));
    assert!(second.close().success());
}

/// Regression (23 Dec 2026): three quarters of all changes on a busy Mac were
/// inside ignored folders, and every one of them was observed and saved.
#[test]
fn changes_inside_ignored_folders_are_summarized_instead_of_listed() {
    let temp = TempDir::new().expect("tempdir");
    let root = std::fs::canonicalize(temp.path()).expect("root");
    let ignored = root.join("node_modules/package");
    std::fs::create_dir_all(&ignored).expect("ignored folder");
    std::thread::sleep(Duration::from_millis(1000));

    let watch = Watch::start(json!({
        "paths": [root],
        "latencyMs": 10,
        "sources": [root],
        "ignores": [{ "kind": "glob", "pattern": "**/node_modules/**" }],
    }));
    let checkpoint = watch.next()["currentEventId"].as_u64().expect("event id");
    for index in 0..50 {
        std::fs::write(ignored.join(format!("{index}.js")), "x").expect("ignored change");
    }
    let kept = root.join("kept.txt");
    std::fs::write(&kept, "x").expect("kept change");
    let kept = kept.to_string_lossy().into_owned();
    let ignored = ignored.to_string_lossy().into_owned();
    let (mut listed, mut folders, mut through) = (Vec::new(), Vec::new(), checkpoint);
    while !listed.contains(&kept) || !folders.contains(&ignored) {
        let line = watch.next();
        // The position covers dropped changes too, so none of them replays.
        through = through.max(line["through"].as_u64().expect("position"));
        for event in line["events"].as_array().expect("events") {
            listed.push(event[2].as_str().expect("path").to_owned());
        }
        for folder in line["ignored"].as_array().into_iter().flatten() {
            folders.push(folder.as_str().expect("folder").to_owned());
        }
    }
    assert!(through > checkpoint);
    assert!(
        !listed.iter().any(|path| path.contains("node_modules")),
        "{listed:?}"
    );
    assert!(watch.close().success());
}

#[test]
fn refuses_an_invalid_request() {
    let mut child = Command::new(env!("CARGO_BIN_EXE_commander-indexer"))
        .arg("watch")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn watch");
    let mut stdin = child.stdin.take().expect("stdin");
    writeln!(stdin, "{}", json!({ "paths": ["relative"] })).expect("request");
    drop(stdin);
    let output = child.wait_with_output().expect("output");
    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stderr).contains("absolute"));
}
