//! The macOS change journal (FSEvents) as a narrow, safe adapter.
//!
//! FSEvents keeps a persistent per-volume record of which paths changed. A
//! stream started from a stored event ID first replays everything recorded
//! since then, marks the end of that history, and then continues live. This
//! lets an index catch up on changes made while its owner was not running,
//! instead of rescanning every volume. Event IDs are only meaningful while the
//! volume's journal UUID is unchanged: a purged or recreated journal, or an
//! erased disk, gets a new UUID, and its old IDs must not be replayed.
//!
//! No traversal or file access is performed here; callers receive paths and
//! hint flags and reconcile against the filesystem themselves.

use std::path::PathBuf;
use std::time::Duration;

/// One reported change. `flags` are FSEvents hints, not a replayable log.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct JournalEvent {
    pub id: u64,
    pub flags: u32,
    pub path: String,
}

/// Rescan this directory and everything below it: events were coalesced or dropped.
pub const FLAG_MUST_SCAN_SUBDIRS: u32 = 0x0000_0001;
pub const FLAG_USER_DROPPED: u32 = 0x0000_0002;
pub const FLAG_KERNEL_DROPPED: u32 = 0x0000_0004;
/// The event ID counter wrapped: stored IDs are no longer valid.
pub const FLAG_EVENT_IDS_WRAPPED: u32 = 0x0000_0008;
/// Sentinel after replayed history; its path carries no meaning.
pub const FLAG_HISTORY_DONE: u32 = 0x0000_0010;
/// A watched root itself, or a directory above it, moved or was removed.
pub const FLAG_ROOT_CHANGED: u32 = 0x0000_0020;
pub const FLAG_MOUNT: u32 = 0x0000_0040;
pub const FLAG_UNMOUNT: u32 = 0x0000_0080;
pub const FLAG_ITEM_CREATED: u32 = 0x0000_0100;
pub const FLAG_ITEM_REMOVED: u32 = 0x0000_0200;
pub const FLAG_ITEM_RENAMED: u32 = 0x0000_0800;
pub const FLAG_ITEM_IS_DIR: u32 = 0x0002_0000;

/// Identity of one volume's journal, for deciding whether stored IDs replay.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct JournalVolume {
    pub path: PathBuf,
    /// `st_dev`; a remount usually assigns a new one.
    pub device: u64,
    /// `None` when the volume keeps no journal (for example read-only media).
    pub uuid: Option<String>,
}

#[derive(Debug)]
pub struct JournalError(pub String);

impl std::fmt::Display for JournalError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.0)
    }
}

impl std::error::Error for JournalError {}

pub type Deliver = Box<dyn FnMut(Vec<JournalEvent>) + Send + 'static>;

/// Describes the journal identity of the volume holding each path.
pub fn describe_volumes(paths: &[PathBuf]) -> Vec<JournalVolume> {
    use std::os::unix::fs::MetadataExt;
    paths
        .iter()
        .filter_map(|path| {
            let device = std::fs::metadata(path).ok()?.dev();
            Some(JournalVolume {
                path: path.clone(),
                device,
                uuid: imp::journal_uuid(device),
            })
        })
        .collect()
}

/// The most recent event ID system-wide, if the platform has a journal.
pub fn current_event_id() -> Option<u64> {
    imp::current_event_id()
}

/// A running journal stream. Dropping it stops delivery and joins its thread.
pub struct JournalWatch {
    inner: Option<imp::Stream>,
}

impl JournalWatch {
    /// Watches `paths` recursively. With `since`, history after that event ID
    /// is delivered first, then an event flagged [`FLAG_HISTORY_DONE`].
    /// `exclude` (at most eight paths) suppresses events beneath those paths.
    pub fn start(
        paths: &[PathBuf],
        exclude: &[PathBuf],
        since: Option<u64>,
        latency: Duration,
        deliver: Deliver,
    ) -> Result<Self, JournalError> {
        if paths.is_empty() {
            return Err(JournalError("no paths to watch".into()));
        }
        if exclude.len() > 8 {
            return Err(JournalError("at most eight excluded paths".into()));
        }
        for path in paths.iter().chain(exclude) {
            if !path.is_absolute() || path.as_os_str().is_empty() {
                return Err(JournalError(format!(
                    "not an absolute path: {}",
                    path.display()
                )));
            }
        }
        Ok(Self {
            inner: Some(imp::Stream::start(paths, exclude, since, latency, deliver)?),
        })
    }

    pub fn stop(mut self) {
        if let Some(inner) = self.inner.take() {
            inner.stop();
        }
    }
}

impl Drop for JournalWatch {
    fn drop(&mut self) {
        if let Some(inner) = self.inner.take() {
            inner.stop();
        }
    }
}

pub fn is_supported() -> bool {
    cfg!(target_os = "macos")
}

#[cfg(target_os = "macos")]
mod imp {
    use super::{Deliver, JournalError, JournalEvent, FLAG_HISTORY_DONE};
    use fsevent_sys as fs;
    use fsevent_sys::core_foundation as cf;
    use std::ffi::{CStr, CString};
    use std::os::raw::{c_char, c_void};
    use std::os::unix::ffi::OsStrExt;
    use std::path::PathBuf;
    use std::sync::mpsc;
    use std::thread::JoinHandle;
    use std::time::Duration;

    #[link(name = "CoreServices", kind = "framework")]
    extern "C" {
        fn FSEventsCopyUUIDForDevice(dev: libc::dev_t) -> cf::CFRef;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFUUIDCreateString(allocator: cf::CFRef, uuid: cf::CFRef) -> cf::CFStringRef;
    }

    pub(super) fn current_event_id() -> Option<u64> {
        // SAFETY: a stateless query of the FSEvents service.
        Some(unsafe { fs::FSEventsGetCurrentEventId() })
    }

    pub(super) fn journal_uuid(device: u64) -> Option<String> {
        let device = libc::dev_t::try_from(device).ok()?;
        // SAFETY: a stateless query; a non-null result is an owned CFUUID that
        // is released below, as is the owned string created from it.
        unsafe {
            let uuid = FSEventsCopyUUIDForDevice(device);
            if uuid.is_null() {
                return None;
            }
            let text = CFUUIDCreateString(cf::kCFAllocatorDefault, uuid);
            cf::CFRelease(uuid);
            if text.is_null() {
                return None;
            }
            let value = cf_string(text);
            cf::CFRelease(text);
            value
        }
    }

    /// Copies a CFString into Rust. The caller keeps ownership of `text`.
    unsafe fn cf_string(text: cf::CFStringRef) -> Option<String> {
        let mut buffer = [0 as c_char; 128];
        // SAFETY: the buffer is writable for its stated length and the
        // conversion NUL-terminates on success.
        let copied = unsafe {
            cf::CFStringGetCString(
                text,
                buffer.as_mut_ptr(),
                buffer.len() as cf::CFIndex,
                cf::kCFStringEncodingUTF8,
            )
        };
        if !copied {
            return None;
        }
        // SAFETY: NUL-terminated within `buffer` after a successful copy.
        Some(
            unsafe { CStr::from_ptr(buffer.as_ptr()) }
                .to_string_lossy()
                .into_owned(),
        )
    }

    struct Callback {
        deliver: Deliver,
    }

    /// The thread's run loop, so another thread may stop it. `CFRunLoopStop`
    /// is documented as callable from any thread.
    struct RunLoop(cf::CFRunLoopRef);
    // SAFETY: only used to call CFRunLoopStop, which is thread-safe.
    unsafe impl Send for RunLoop {}

    pub(super) struct Stream {
        run_loop: RunLoop,
        thread: Option<JoinHandle<()>>,
    }

    extern "C" fn callback(
        _stream: fs::FSEventStreamRef,
        info: *mut c_void,
        count: usize,
        paths: *mut c_void,
        flags: *const fs::FSEventStreamEventFlags,
        ids: *const fs::FSEventStreamEventId,
    ) {
        // Never unwind across the C boundary.
        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            if info.is_null() || paths.is_null() || flags.is_null() || ids.is_null() {
                return;
            }
            // SAFETY: FSEvents passes `count` entries in each array for the
            // duration of this call. Without kFSEventStreamCreateFlagUseCFTypes
            // `paths` is an array of NUL-terminated C strings. `info` is the
            // Callback owned by the stream thread, which outlives the stream.
            let (callback, paths, flags, ids) = unsafe {
                (
                    &mut *(info as *mut Callback),
                    std::slice::from_raw_parts(paths as *const *const c_char, count),
                    std::slice::from_raw_parts(flags, count),
                    std::slice::from_raw_parts(ids, count),
                )
            };
            let mut events = Vec::with_capacity(count);
            for index in 0..count {
                let flag = flags[index];
                let path = if paths[index].is_null() || flag & FLAG_HISTORY_DONE != 0 {
                    String::new()
                } else {
                    // SAFETY: a non-null, NUL-terminated string from FSEvents.
                    unsafe { CStr::from_ptr(paths[index]) }
                        .to_string_lossy()
                        .into_owned()
                };
                events.push(JournalEvent {
                    id: ids[index],
                    flags: flag,
                    path,
                });
            }
            (callback.deliver)(events);
        }));
    }

    /// Owned CFArray of CFStrings, released with its elements.
    struct PathArray(cf::CFMutableArrayRef);

    impl PathArray {
        fn new(paths: &[PathBuf]) -> Result<Self, JournalError> {
            // SAFETY: creates an owned mutable array that retains CF elements.
            let array = unsafe {
                cf::CFArrayCreateMutable(cf::kCFAllocatorDefault, 0, &cf::kCFTypeArrayCallBacks)
            };
            if array.is_null() {
                return Err(JournalError("could not allocate the path list".into()));
            }
            let owned = Self(array);
            for path in paths {
                let text = CString::new(path.as_os_str().as_bytes())
                    .map_err(|_| JournalError(format!("invalid path: {}", path.display())))?;
                // SAFETY: `text` is NUL-terminated and outlives the call. The
                // array retains the new string, so this reference is released.
                unsafe {
                    let value = cf::CFStringCreateWithCString(
                        cf::kCFAllocatorDefault,
                        text.as_ptr(),
                        cf::kCFStringEncodingUTF8,
                    );
                    if value.is_null() {
                        return Err(JournalError(format!("invalid path: {}", path.display())));
                    }
                    cf::CFArrayAppendValue(owned.0, value);
                    cf::CFRelease(value);
                }
            }
            Ok(owned)
        }
    }

    impl Drop for PathArray {
        fn drop(&mut self) {
            // SAFETY: the array is owned here and released exactly once.
            unsafe { cf::CFRelease(self.0) };
        }
    }

    impl Stream {
        pub(super) fn start(
            paths: &[PathBuf],
            exclude: &[PathBuf],
            since: Option<u64>,
            latency: Duration,
            deliver: Deliver,
        ) -> Result<Self, JournalError> {
            let paths = paths.to_vec();
            let exclude = exclude.to_vec();
            let (ready, started) = mpsc::channel::<Result<RunLoop, JournalError>>();
            let thread = std::thread::Builder::new()
                .name("commander-change-journal".into())
                .spawn(move || run(paths, exclude, since, latency, deliver, ready))
                .map_err(|error| {
                    JournalError(format!("could not start the journal thread: {error}"))
                })?;
            match started.recv() {
                Ok(Ok(run_loop)) => Ok(Self {
                    run_loop,
                    thread: Some(thread),
                }),
                Ok(Err(error)) => {
                    let _ = thread.join();
                    Err(error)
                }
                Err(_) => {
                    let _ = thread.join();
                    Err(JournalError(
                        "the journal thread exited during startup".into(),
                    ))
                }
            }
        }

        pub(super) fn stop(mut self) {
            // SAFETY: CFRunLoopStop is thread-safe; the run loop belongs to the
            // stream thread, which is still alive until joined below.
            unsafe { cf::CFRunLoopStop(self.run_loop.0) };
            if let Some(thread) = self.thread.take() {
                let _ = thread.join();
            }
        }
    }

    fn run(
        paths: Vec<PathBuf>,
        exclude: Vec<PathBuf>,
        since: Option<u64>,
        latency: Duration,
        deliver: Deliver,
        ready: mpsc::Sender<Result<RunLoop, JournalError>>,
    ) {
        let watched = match PathArray::new(&paths) {
            Ok(array) => array,
            Err(error) => {
                let _ = ready.send(Err(error));
                return;
            }
        };
        let excluded = match PathArray::new(&exclude) {
            Ok(array) => array,
            Err(error) => {
                let _ = ready.send(Err(error));
                return;
            }
        };
        let mut state = Box::new(Callback { deliver });
        let context = fs::FSEventStreamContext {
            version: 0,
            info: (&mut *state as *mut Callback).cast(),
            retain: None,
            release: None,
            copy_description: None,
        };
        let flags = fs::kFSEventStreamCreateFlagNoDefer
            | fs::kFSEventStreamCreateFlagWatchRoot
            | fs::kFSEventStreamCreateFlagFileEvents;
        // SAFETY: every pointer passed is valid for the call; FSEvents copies
        // the context and retains the path array. `state` lives until the
        // stream is invalidated and released at the end of this function.
        let stream = unsafe {
            fs::FSEventStreamCreate(
                cf::kCFAllocatorDefault,
                callback,
                &context,
                watched.0,
                since.unwrap_or(fs::kFSEventStreamEventIdSinceNow),
                latency.as_secs_f64(),
                flags,
            )
        };
        if stream.is_null() {
            let _ = ready.send(Err(JournalError("FSEvents refused the stream".into())));
            return;
        }
        // SAFETY: `stream` is a live stream owned by this thread; the run loop
        // is this thread's own. The stream is stopped, invalidated and
        // released exactly once below, after the run loop returns.
        unsafe {
            if !exclude.is_empty() {
                fs::FSEventStreamSetExclusionPaths(stream, excluded.0);
            }
            let run_loop = cf::CFRunLoopGetCurrent();
            fs::FSEventStreamScheduleWithRunLoop(stream, run_loop, cf::kCFRunLoopDefaultMode);
            if fs::FSEventStreamStart(stream) == 0 {
                fs::FSEventStreamInvalidate(stream);
                fs::FSEventStreamRelease(stream);
                let _ = ready.send(Err(JournalError(
                    "FSEvents could not start the stream".into(),
                )));
                return;
            }
            if ready.send(Ok(RunLoop(run_loop))).is_err() {
                fs::FSEventStreamStop(stream);
                fs::FSEventStreamInvalidate(stream);
                fs::FSEventStreamRelease(stream);
                return;
            }
            cf::CFRunLoopRun();
            fs::FSEventStreamStop(stream);
            fs::FSEventStreamInvalidate(stream);
            fs::FSEventStreamRelease(stream);
        }
        drop(state);
        drop(watched);
        drop(excluded);
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    use super::{Deliver, JournalError};
    use std::path::PathBuf;
    use std::time::Duration;

    pub(super) fn current_event_id() -> Option<u64> {
        None
    }

    pub(super) fn journal_uuid(_: u64) -> Option<String> {
        None
    }

    pub(super) struct Stream;

    impl Stream {
        pub(super) fn start(
            _: &[PathBuf],
            _: &[PathBuf],
            _: Option<u64>,
            _: Duration,
            _: Deliver,
        ) -> Result<Self, JournalError> {
            Err(JournalError(
                "the change journal is only available on macOS".into(),
            ))
        }

        pub(super) fn stop(self) {}
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Instant;

    fn collect(
        receiver: &mpsc::Receiver<Vec<JournalEvent>>,
        until: impl Fn(&[JournalEvent]) -> bool,
    ) -> Vec<JournalEvent> {
        let deadline = Instant::now() + Duration::from_secs(10);
        let mut events = Vec::new();
        while Instant::now() < deadline {
            if let Ok(batch) = receiver.recv_timeout(Duration::from_millis(100)) {
                events.extend(batch);
                if until(&events) {
                    break;
                }
            }
        }
        events
    }

    fn canonical_temp() -> tempfile::TempDir {
        tempfile::tempdir().unwrap()
    }

    #[test]
    fn reports_live_changes_with_increasing_ids() {
        let directory = canonical_temp();
        let root = std::fs::canonicalize(directory.path()).unwrap();
        let (sender, receiver) = mpsc::channel();
        let watch = JournalWatch::start(
            std::slice::from_ref(&root),
            &[],
            None,
            Duration::from_millis(10),
            Box::new(move |events| {
                let _ = sender.send(events);
            }),
        )
        .unwrap();
        std::thread::sleep(Duration::from_millis(200));
        let created = root.join("created.txt");
        std::fs::write(&created, b"x").unwrap();
        let target = created.to_string_lossy().into_owned();
        let events = collect(&receiver, |events| {
            events.iter().any(|event| event.path == target)
        });
        watch.stop();
        let event = events
            .iter()
            .find(|event| event.path == target)
            .expect("the created file is reported");
        assert!(event.flags & FLAG_ITEM_CREATED != 0);
        assert!(event.id > 0);
    }

    #[test]
    fn replays_changes_made_while_no_stream_was_running() {
        let directory = canonical_temp();
        let root = std::fs::canonicalize(directory.path()).unwrap();
        let checkpoint = current_event_id().expect("macOS has a change journal");
        // Nothing is watching: this is the "Commander was closed" gap.
        let offline = root.join("made-while-closed.txt");
        std::fs::write(&offline, b"x").unwrap();
        // Give fseventsd its usual moment to record the change.
        std::thread::sleep(Duration::from_millis(1500));

        let (sender, receiver) = mpsc::channel();
        let watch = JournalWatch::start(
            std::slice::from_ref(&root),
            &[],
            Some(checkpoint),
            Duration::from_millis(10),
            Box::new(move |events| {
                let _ = sender.send(events);
            }),
        )
        .unwrap();
        let events = collect(&receiver, |events| {
            events
                .iter()
                .any(|event| event.flags & FLAG_HISTORY_DONE != 0)
        });
        watch.stop();
        let target = offline.to_string_lossy().into_owned();
        let done = events
            .iter()
            .position(|event| event.flags & FLAG_HISTORY_DONE != 0)
            .expect("history replay ends with a sentinel");
        assert!(
            events[..done].iter().any(|event| event.path == target),
            "the offline change is replayed before the sentinel: {events:?}"
        );
    }

    #[test]
    fn excluded_paths_are_not_reported() {
        let directory = canonical_temp();
        let root = std::fs::canonicalize(directory.path()).unwrap();
        let private = root.join("database");
        std::fs::create_dir(&private).unwrap();
        // Let the directory's own creation settle before watching starts.
        std::thread::sleep(Duration::from_millis(1000));
        let (sender, receiver) = mpsc::channel();
        let watch = JournalWatch::start(
            std::slice::from_ref(&root),
            std::slice::from_ref(&private),
            None,
            Duration::from_millis(10),
            Box::new(move |events| {
                let _ = sender.send(events);
            }),
        )
        .unwrap();
        std::thread::sleep(Duration::from_millis(200));
        std::fs::write(private.join("index.sqlite3-wal"), b"x").unwrap();
        let marker = root.join("visible.txt");
        std::fs::write(&marker, b"x").unwrap();
        let target = marker.to_string_lossy().into_owned();
        let events = collect(&receiver, |events| {
            events.iter().any(|event| event.path == target)
        });
        watch.stop();
        assert!(events.iter().any(|event| event.path == target));
        let inside = format!("{}/", private.to_string_lossy());
        assert!(
            !events.iter().any(|event| event.path.starts_with(&inside)),
            "{events:?}"
        );
    }

    #[test]
    fn describes_the_journal_of_a_local_volume() {
        let volumes = describe_volumes(&[std::env::temp_dir()]);
        assert_eq!(volumes.len(), 1);
        assert!(volumes[0].device != 0);
        assert_eq!(volumes[0].uuid.as_ref().map(String::len), Some(36));
    }

    #[test]
    fn rejects_relative_paths() {
        let error = JournalWatch::start(
            &[PathBuf::from("relative")],
            &[],
            None,
            Duration::from_millis(10),
            Box::new(|_| {}),
        )
        .err()
        .expect("relative paths are refused");
        assert!(error.0.contains("absolute"));
    }
}
