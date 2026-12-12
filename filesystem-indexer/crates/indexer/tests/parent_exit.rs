#![cfg(unix)]

use std::io::{BufRead, BufReader};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use tempfile::TempDir;

/// A parent that crashes cannot close the adapter's input, so the adapter has
/// to notice the parent is gone instead of waiting for the end of its input.
#[test]
fn served_adapter_exits_when_its_parent_exits() {
    let temp = TempDir::new().expect("tempdir");
    let database = temp.path().join("index.sqlite3");
    // The shell starts the adapter in the background with this test's pipe as
    // its input, waits until it has opened its database (after it records its
    // parent), prints its pid and exits. The pipe stays open, so only the
    // parent watch can end the adapter.
    let mut shell = Command::new("/bin/sh")
        .args([
            "-c",
            r#"exec 3<&0
"$0" serve --database "$1" <&3 >/dev/null &
adapter=$!
while [ ! -e "$1" ]; do sleep 0.05; done
echo "$adapter""#,
            env!("CARGO_BIN_EXE_commander-indexer"),
            database.to_str().expect("path"),
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn shell");
    // Like a crashed host, nobody reads the adapter's stderr any more, so a
    // diagnostic it writes on the way out fails with a broken pipe.
    drop(shell.stderr.take());
    let input = shell.stdin.take().expect("stdin");
    let mut line = String::new();
    BufReader::new(shell.stdout.take().expect("stdout"))
        .read_line(&mut line)
        .expect("adapter pid");
    assert!(shell.wait().expect("shell exit").success());
    let raw: i32 = line.trim().parse().expect("numeric pid");
    let adapter = rustix::process::Pid::from_raw(raw).expect("nonzero pid");

    let deadline = Instant::now() + Duration::from_secs(5);
    while rustix::process::test_kill_process(adapter).is_ok() {
        if Instant::now() > deadline {
            let _ = rustix::process::kill_process(adapter, rustix::process::Signal::KILL);
            panic!("the adapter kept running after its parent exited");
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    drop(input);
}
