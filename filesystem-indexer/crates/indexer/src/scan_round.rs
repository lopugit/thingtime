//! Saved progress of a full scan, so a scan stopped by its timeout resumes.
//!
//! A full scan stages every record it finds in a database beside the index
//! and commits as it goes, together with the directories it has finished and
//! the queue of directories still to visit. A scan that is stopped, whether by
//! its timeout or by the process ending, continues from that point next time
//! instead of starting again, so any timeout eventually completes it.
//!
//! Live saves keep running while a scan is in progress. While a round is
//! open they log the paths they saved, and the scan's publication leaves those
//! paths to them, so it never replaces a newer observation with an older one.
use super::{
    bounded_walk, path_text, IndexConfiguration, IndexResourceLimits, IndexSource, IndexerError,
};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

/// Metadata key prefix marking a full scan in progress for one source family.
const ROUND_KEY_PREFIX: &str = "full_scan_round:";
/// SQL condition true while any family has a full scan in progress.
pub(super) const ANY_ROUND: &str =
    "EXISTS (SELECT 1 FROM main.metadata WHERE key >= 'full_scan_round:' AND key < 'full_scan_round;')";
/// Table name of the staged records, attached as the `scan` database.
pub(super) const STAGE: &str = "scan.stage";

pub(super) struct ScanRound {
    key: String,
    database: PathBuf,
    frontier: PathBuf,
}

/// Where one source's scan starts or resumes.
pub(super) struct SourceScan {
    /// Index generation when this source's scan began. Rows written later
    /// came from live saves and are newer than anything the scan staged.
    pub(super) since_generation: i64,
    /// Directories an interrupted attempt already finished.
    pub(super) finished: HashSet<PathBuf>,
    pub(super) frontier: PathBuf,
}

/// The directory beside the index that holds saved scan progress.
pub(super) fn directory(database_path: &Path) -> PathBuf {
    let mut path = database_path.as_os_str().to_os_string();
    path.push(".scan");
    PathBuf::from(path)
}

impl ScanRound {
    /// Opens or continues the round for a full scan. Returns `None` for live
    /// saves, capped indexes (always rebuilt whole) and while another process
    /// is running the same scan.
    pub(super) fn open(
        connection: &Connection,
        database_path: &Path,
        configuration: &IndexConfiguration,
    ) -> Result<Option<Self>, IndexerError> {
        if !configuration.changed_paths.is_empty() || configuration.max_entries.is_some() {
            return Ok(None);
        }
        let family = family(&configuration.prune_source_prefixes);
        let directory = directory(database_path);
        fs::create_dir_all(&directory)?;
        let round = Self {
            key: format!("{ROUND_KEY_PREFIX}{family}"),
            database: directory.join(format!("{family}.sqlite3")),
            frontier: directory.join(format!("{family}.frontier")),
        };
        detach(connection);
        connection.execute("ATTACH DATABASE ?1 AS scan", [path_text(&round.database)?])?;
        match round.prepare(connection, configuration) {
            Ok(true) => Ok(Some(round)),
            Ok(false) => {
                detach(connection);
                Ok(None)
            }
            Err(error) => {
                detach(connection);
                Err(error)
            }
        }
    }

    fn prepare(
        &self,
        connection: &Connection,
        configuration: &IndexConfiguration,
    ) -> Result<bool, IndexerError> {
        connection.execute_batch(
            "PRAGMA scan.journal_mode=WAL;
             PRAGMA scan.synchronous=OFF;
             CREATE TABLE IF NOT EXISTS scan.meta (key TEXT PRIMARY KEY, value) WITHOUT ROWID;
             CREATE TABLE IF NOT EXISTS scan.sources (
               source_id TEXT PRIMARY KEY,
               finished INTEGER NOT NULL,
               since_generation INTEGER NOT NULL,
               -- The last stage row published, once publication has begun.
               published_path TEXT,
               published_kind TEXT
             ) WITHOUT ROWID;
             CREATE TABLE IF NOT EXISTS scan.stage (
               path TEXT NOT NULL, name TEXT NOT NULL, parent TEXT NOT NULL,
               kind TEXT NOT NULL, modified_at_ms INTEGER, size INTEGER,
               PRIMARY KEY (path, kind)
             ) WITHOUT ROWID;
             CREATE TABLE IF NOT EXISTS scan.finished (path TEXT PRIMARY KEY) WITHOUT ROWID;",
        )?;
        let owner: Option<i64> = meta(connection, "owner")?;
        let me = i64::from(std::process::id());
        if owner.is_some_and(|pid| pid != me && bounded_walk::process_alive(pid)) {
            return Ok(false);
        }
        connection.execute(
            "INSERT OR REPLACE INTO scan.meta(key, value) VALUES ('owner', ?1)",
            [me],
        )?;
        let wanted = configuration_key(configuration)?;
        let saved: Option<String> = meta(connection, "configuration")?;
        let in_progress: bool = connection.query_row(
            "SELECT EXISTS(SELECT 1 FROM main.metadata WHERE key = ?1)",
            [&self.key],
            |row| row.get(0),
        )?;
        if saved.as_deref() != Some(wanted.as_str()) || !in_progress {
            // Other rules, or nothing in progress: start a new round.
            connection.execute_batch(
                "DELETE FROM scan.sources; DELETE FROM scan.stage; DELETE FROM scan.finished;",
            )?;
            self.remove_frontier();
            connection.execute(
                "INSERT OR REPLACE INTO scan.meta(key, value) VALUES ('configuration', ?1)",
                [&wanted],
            )?;
            connection.execute(
                "INSERT OR REPLACE INTO main.metadata(key, value) VALUES (?1, ?2)",
                params![self.key, current_generation(connection)?],
            )?;
        }
        Ok(true)
    }

    /// Where to scan `source`, or `None` when this round already published it.
    pub(super) fn source(
        &self,
        connection: &Connection,
        source: &IndexSource,
    ) -> Result<Option<SourceScan>, IndexerError> {
        let row: Option<(bool, i64)> = connection
            .query_row(
                "SELECT finished, since_generation FROM scan.sources WHERE source_id = ?1",
                [&source.id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        let since_generation = match row {
            Some((true, _)) => return Ok(None),
            Some((false, since_generation)) => since_generation,
            None => {
                // Saved progress belongs to another source; start this one.
                connection.execute_batch(
                    "DELETE FROM scan.sources WHERE finished = 0;
                     DELETE FROM scan.stage; DELETE FROM scan.finished;",
                )?;
                self.remove_frontier();
                let since_generation = current_generation(connection)?;
                connection.execute(
                    "INSERT INTO scan.sources(source_id, finished, since_generation) VALUES (?1, 0, ?2)",
                    params![source.id, since_generation],
                )?;
                since_generation
            }
        };
        let mut statement = connection.prepare("SELECT path FROM scan.finished")?;
        let finished = statement
            .query_map([], |row| row.get::<_, String>(0))?
            .map(|path| path.map(PathBuf::from))
            .collect::<Result<_, _>>()?;
        Ok(Some(SourceScan {
            since_generation,
            finished,
            frontier: self.frontier.clone(),
        }))
    }

    /// Records that `source` is published and drops its staged rows.
    pub(super) fn source_published(
        &self,
        connection: &Connection,
        source: &IndexSource,
    ) -> Result<(), IndexerError> {
        connection.execute(
            "UPDATE scan.sources SET finished = 1 WHERE source_id = ?1",
            [&source.id],
        )?;
        connection.execute_batch("DELETE FROM scan.stage; DELETE FROM scan.finished;")?;
        self.remove_frontier();
        Ok(())
    }

    /// Detaches the saved progress. A completed round removes it, and the
    /// touched-path log once no other round needs it.
    pub(super) fn close(self, connection: &Connection, completed: bool) {
        if completed {
            let _ = connection.execute("DELETE FROM main.metadata WHERE key = ?1", [&self.key]);
            let _ = connection.execute_batch(&format!(
                "DELETE FROM main.record_touched WHERE NOT {ANY_ROUND};"
            ));
        }
        detach(connection);
        if completed {
            for path in with_sidecars(&self.database) {
                let _ = fs::remove_file(path);
            }
            self.remove_frontier();
        }
    }

    fn remove_frontier(&self) {
        for path in with_sidecars(&self.frontier) {
            let _ = fs::remove_file(path);
        }
    }
}

fn detach(connection: &Connection) {
    let attached: bool = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_database_list WHERE name = 'scan')",
            [],
            |row| row.get(0),
        )
        .unwrap_or(false);
    if attached {
        let _ = connection.execute_batch("DETACH DATABASE scan;");
    }
}

fn meta<T: rusqlite::types::FromSql>(
    connection: &Connection,
    key: &str,
) -> Result<Option<T>, IndexerError> {
    Ok(connection
        .query_row("SELECT value FROM scan.meta WHERE key = ?1", [key], |row| {
            row.get(0)
        })
        .optional()?)
}

pub(super) fn current_generation(connection: &Connection) -> Result<i64, IndexerError> {
    Ok(connection.query_row(
        "SELECT COALESCE((SELECT value FROM main.metadata WHERE key = 'generation'), 0)",
        [],
        |row| row.get(0),
    )?)
}

/// The rules that decide what a scan finds. Resource limits only pace it.
fn configuration_key(configuration: &IndexConfiguration) -> Result<String, IndexerError> {
    let mut key = configuration.clone();
    key.changed_paths.clear();
    key.resource_limits = IndexResourceLimits::default();
    // The prefix names the publication method: a round another method began
    // publishing is started again rather than finished by this one.
    serde_json::to_string(&key)
        .map(|key| format!("2:{key}"))
        .map_err(|error| IndexerError::new("invalid_configuration", error.to_string()))
}

/// Separate source families (files, apps) keep separate rounds.
fn family(prefixes: &[String]) -> String {
    let name: String = prefixes
        .join("-")
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() {
                character
            } else {
                '-'
            }
        })
        .collect();
    let name = name.trim_matches('-');
    if name.is_empty() {
        "all".to_owned()
    } else {
        name.to_owned()
    }
}

fn with_sidecars(path: &Path) -> [PathBuf; 3] {
    let sidecar = |suffix: &str| {
        let mut name = path.as_os_str().to_os_string();
        name.push(suffix);
        PathBuf::from(name)
    };
    [path.to_owned(), sidecar("-wal"), sidecar("-shm")]
}
