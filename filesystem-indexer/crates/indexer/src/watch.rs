//! `commander-indexer watch`: the macOS change journal as JSON lines.
//!
//! The first input line is the request. Output is one `started` line, then a
//! `changes` line per delivered batch: `[eventId, flags, path]` triples, with
//! history replayed first when `since` is given. Changes the ignore rules
//! exclude are not listed: `ignored` names the folders they happened in, and
//! `through` is the last event ID the batch covers, listed or not. The stream stops when input
//! reaches end of file, which is how the owning process ends it.

use commander_indexer::{EventFilter, IgnoreRule, IndexerError};
use commander_platform::change_journal::{self, JournalEvent, JournalWatch};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::io::{BufRead, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::Duration;

const MAX_REQUEST_BYTES: u64 = 1024 * 1024;
/// FSEvents coalesces within this window; the daemon applies its own delay.
const MAX_LATENCY_MS: u64 = 10_000;
/// Batches held for a slow reader; beyond it macOS drops, and says so.
const MAX_WAITING_BATCHES: usize = 1_024;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WatchRequest {
    paths: Vec<PathBuf>,
    #[serde(default)]
    exclude: Vec<PathBuf>,
    /// Replay history after this event ID; absent streams from now.
    #[serde(default)]
    since: Option<u64>,
    #[serde(default)]
    latency_ms: u64,
    /// Paths whose volume journal identity is reported in `started`.
    #[serde(default)]
    volumes: Vec<PathBuf>,
    /// Index source roots and ignore rules; changes they exclude are dropped.
    #[serde(default)]
    sources: Vec<PathBuf>,
    #[serde(default)]
    ignores: Vec<IgnoreRule>,
}

/// These describe the stream or a volume, not a path the rules can exclude.
const STREAM_FLAGS: u32 = change_journal::FLAG_EVENT_IDS_WRAPPED
    | change_journal::FLAG_HISTORY_DONE
    | change_journal::FLAG_ROOT_CHANGED
    | change_journal::FLAG_MOUNT
    | change_journal::FLAG_UNMOUNT;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Started {
    event: &'static str,
    /// The journal position before the stream began: a safe checkpoint when
    /// nothing is being replayed.
    current_event_id: Option<u64>,
    replaying: bool,
    volumes: Vec<Volume>,
}

#[derive(Serialize)]
struct Volume {
    path: PathBuf,
    device: u64,
    uuid: Option<String>,
}

#[derive(Serialize)]
struct Changes<'a> {
    event: &'static str,
    events: Vec<(u64, u32, &'a str)>,
    #[serde(skip_serializing_if = "BTreeSet::is_empty")]
    ignored: BTreeSet<&'a str>,
    through: u64,
}

/// Journal identity of volumes mounted during the stream, so the owner can
/// later tell whether their history still covers a gap.
#[derive(Serialize)]
struct Mounted {
    event: &'static str,
    volumes: Vec<Volume>,
}

fn volumes(paths: &[PathBuf]) -> Vec<Volume> {
    change_journal::describe_volumes(paths)
        .into_iter()
        .map(|volume| Volume {
            path: volume.path,
            device: volume.device,
            uuid: volume.uuid,
        })
        .collect()
}

fn write_line(writer: &mut impl Write, value: &impl Serialize) -> std::io::Result<()> {
    serde_json::to_writer(&mut *writer, value)?;
    writer.write_all(b"\n")?;
    writer.flush()
}

fn report(
    writer: &mut impl Write,
    filter: &mut EventFilter,
    events: &[JournalEvent],
) -> std::io::Result<()> {
    let mut changes = Changes {
        event: "changes",
        events: Vec::new(),
        ignored: BTreeSet::new(),
        through: events.iter().map(|event| event.id).max().unwrap_or(0),
    };
    for event in events {
        let path = Path::new(&event.path);
        if event.flags & STREAM_FLAGS == 0 && filter.ignores(path) {
            let folder = path.parent().and_then(Path::to_str);
            changes.ignored.extend(folder);
        } else {
            changes
                .events
                .push((event.id, event.flags, event.path.as_str()));
        }
    }
    write_line(writer, &changes)?;
    let mounted: Vec<PathBuf> = events
        .iter()
        .filter(|event| event.flags & change_journal::FLAG_MOUNT != 0)
        .map(|event| PathBuf::from(&event.path))
        .collect();
    if !mounted.is_empty() {
        write_line(
            writer,
            &Mounted {
                event: "mounted",
                volumes: volumes(&mounted),
            },
        )?;
    }
    Ok(())
}

pub fn run(input: impl BufRead, output: impl Write + Send + 'static) -> Result<(), IndexerError> {
    let mut input = input;
    let mut line = Vec::new();
    (&mut input)
        .take(MAX_REQUEST_BYTES)
        .read_until(b'\n', &mut line)?;
    let request: WatchRequest = serde_json::from_slice(&line)
        .map_err(|error| IndexerError::new("invalid_request", error.to_string()))?;
    if !change_journal::is_supported() {
        return Err(IndexerError::new(
            "unsupported",
            "the change journal is only available on macOS",
        ));
    }
    let mut filter = EventFilter::new(request.sources, &request.ignores)?;
    // macOS drops changes for a process that is slow to accept them. The stream
    // only hands them over here; filtering and writing happen on another thread.
    let (deliver, delivered) = mpsc::sync_channel::<Vec<JournalEvent>>(MAX_WAITING_BATCHES);
    let current_event_id = change_journal::current_event_id();
    let watch = JournalWatch::start(
        &request.paths,
        &request.exclude,
        request.since,
        Duration::from_millis(request.latency_ms.min(MAX_LATENCY_MS)),
        Box::new(move |events| {
            let _ = deliver.send(events);
        }),
    )
    .map_err(|error| IndexerError::new("watch_failed", error.to_string()))?;
    let mut writer = BufWriter::new(output);
    let started = Started {
        event: "started",
        current_event_id,
        replaying: request.since.is_some(),
        volumes: volumes(&request.volumes),
    };
    write_line(&mut writer, &started)?;
    let reporting = std::thread::Builder::new()
        .name("commander-change-writer".into())
        .spawn(move || {
            for events in delivered {
                // A closed pipe means the owner is gone; its end of input stops us.
                let _ = report(&mut writer, &mut filter, &events);
            }
        })?;

    // Input carries nothing further; its end is the stop signal.
    let mut sink = [0u8; 4096];
    while input.read(&mut sink)? > 0 {}
    // Stopping the stream drops the sender, which ends the writer.
    watch.stop();
    let _ = reporting.join();
    Ok(())
}
