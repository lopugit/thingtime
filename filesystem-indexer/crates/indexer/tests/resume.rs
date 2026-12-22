//! A full scan killed partway, as Commander stops one that reaches its
//! timeout, continues from its saved progress in the next process.
use rusqlite::{Connection, OpenFlags};
use serde_json::{json, Value};
use std::fs::{create_dir_all, write};
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use tempfile::TempDir;

fn serve(database: &Path) -> (Child, ChildStdin, BufReader<ChildStdout>) {
    let mut child = Command::new(env!("CARGO_BIN_EXE_commander-indexer"))
        .args(["serve", "--database", database.to_str().unwrap()])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("spawn indexer");
    let stdin = child.stdin.take().unwrap();
    let stdout = BufReader::new(child.stdout.take().unwrap());
    (child, stdin, stdout)
}

fn request(root: &Path) -> Value {
    json!({
        "id": "scan",
        "operation": "index",
        "configuration": { "sources": [{ "id": "fixture", "root": root, "kinds": ["file"] }] }
    })
}

fn staged(database: &Path) -> usize {
    let scan = database.with_file_name("index.sqlite3.scan/all.sqlite3");
    Connection::open_with_flags(scan, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .and_then(|scan| scan.query_row("SELECT count(*) FROM stage", [], |row| row.get(0)))
        .unwrap_or(0)
}

#[test]
fn a_killed_full_scan_resumes_in_the_next_process() {
    let temp = TempDir::new().unwrap();
    let root = temp.path().join("root");
    for folder in 0..20 {
        let folder = root.join(format!("d{folder:02}"));
        create_dir_all(&folder).unwrap();
        for file in 0..500 {
            write(folder.join(format!("f{file:03}.txt")), "x").unwrap();
        }
    }
    let root = root.canonicalize().unwrap();
    let database = temp.path().join("state/index.sqlite3");
    create_dir_all(database.parent().unwrap()).unwrap();

    // Killed as soon as it reports 1,000 entries, which are saved by then.
    let (mut child, mut stdin, mut stdout) = serve(&database);
    writeln!(stdin, "{}", request(&root)).unwrap();
    stdin.flush().unwrap();
    loop {
        let mut line = String::new();
        stdout.read_line(&mut line).unwrap();
        let line: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(
            line["event"], "progress",
            "the scan ended before it was killed: {line}"
        );
        if line["progress"]["processed"].as_u64().unwrap() >= 1_000 {
            break;
        }
    }
    child.kill().unwrap();
    child.wait().unwrap();
    // Entries counted in a progress report are saved (the count includes
    // the folders walked).
    let saved = staged(&database);
    assert!((990..10_000).contains(&saved), "{saved}");

    // The next process continues from the saved rows.
    let (mut child, mut stdin, mut stdout) = serve(&database);
    writeln!(stdin, "{}", request(&root)).unwrap();
    stdin.flush().unwrap();
    let mut first = None;
    let result = loop {
        let mut line = String::new();
        stdout.read_line(&mut line).unwrap();
        let line: Value = serde_json::from_str(&line).unwrap();
        if line["event"] == "progress" {
            first.get_or_insert(line["progress"]["indexed"].as_u64().unwrap());
            continue;
        }
        assert_eq!(line["ok"], true, "{line}");
        break line["result"].clone();
    };
    drop(stdin);
    child.wait().unwrap();
    assert!(first.unwrap() >= saved as u64, "{first:?} < {saved}");
    // Saved folders are not walked again; at most the interrupted one is.
    let indexed = result["indexed"].as_u64().unwrap();
    assert!((10_000..=10_500).contains(&indexed), "{indexed}");
    assert_eq!(result["status"]["totalRecords"], 10_000);
    assert!(!database
        .with_file_name("index.sqlite3.scan/all.sqlite3")
        .exists());
}
