//! Drops reported changes the index would ignore anyway.
//!
//! On a busy Mac most filesystem events happen in folders the ignore rules
//! exclude (caches, logs, Git internals, dependencies). Deciding that here, in
//! the process that receives them, keeps them out of every later step. The
//! filter only drops a path when an ignore rule excludes it, or a folder above
//! it, in every source root that contains it; anything uncertain is kept.
use super::{CustomIgnoreMatcher, IgnoreRule, IndexerError};
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};

/// Folder decisions kept between events. A cache budget, not a data limit.
const MAX_CACHED_FOLDERS: usize = 16_384;

pub struct EventFilter {
    matcher: CustomIgnoreMatcher,
    roots: Vec<PathBuf>,
    /// Whether a folder, or one above it, is ignored below a given root.
    folders: HashMap<(usize, PathBuf), bool>,
}

impl EventFilter {
    pub fn new(roots: Vec<PathBuf>, rules: &[IgnoreRule]) -> Result<Self, IndexerError> {
        Ok(Self {
            matcher: CustomIgnoreMatcher::compile(rules)?,
            roots,
            folders: HashMap::new(),
        })
    }

    /// Whether no source would index `path` whatever happened to it.
    pub fn ignores(&mut self, path: &Path) -> bool {
        let path = match path.strip_prefix("/System/Volumes/Data") {
            Ok(relative) => Path::new("/").join(relative),
            Err(_) => path.to_owned(),
        };
        // These files change which paths are ignored, so they always count.
        if path.ends_with(".git/info/exclude") || path.ends_with("git/ignore") {
            return false;
        }
        // A volume's own folder coming or going is a mount, not a change in it.
        if path.parent() == Some(Path::new("/Volumes")) {
            return false;
        }
        // macOS can name only a folder for changes anywhere below it.
        if self.roots.iter().any(|root| root.starts_with(&path)) {
            return false;
        }
        let mut contained = false;
        for index in 0..self.roots.len() {
            if !path.starts_with(&self.roots[index]) {
                continue;
            }
            contained = true;
            if !self.ignored_below(index, &path) {
                return false;
            }
            // `/` also stands for every mounted volume, each its own source
            // whose rules apply from the volume down.
            if self.roots[index] == Path::new("/") {
                if let Some(volume) = volume_of(&path) {
                    if !self.ignored_below_volume(&volume, &path) {
                        return false;
                    }
                }
            }
        }
        contained
    }

    fn ignored_below(&mut self, index: usize, path: &Path) -> bool {
        if path == self.roots[index] {
            return false;
        }
        let relative = path.strip_prefix(&self.roots[index]).unwrap_or(path);
        if self.matcher.is_match(path, relative) {
            return true;
        }
        let Some(parent) = path.parent() else {
            return false;
        };
        let key = (index, parent.to_owned());
        if let Some(ignored) = self.folders.get(&key) {
            return *ignored;
        }
        let ignored = self.ignored_below(index, parent);
        if self.folders.len() >= MAX_CACHED_FOLDERS {
            self.folders.clear();
        }
        self.folders.insert(key, ignored);
        ignored
    }

    fn ignored_below_volume(&self, volume: &Path, path: &Path) -> bool {
        path.ancestors()
            .take_while(|ancestor| *ancestor != volume)
            .any(|ancestor| {
                self.matcher
                    .is_match(ancestor, ancestor.strip_prefix(volume).unwrap_or(ancestor))
            })
    }
}

/// `/Volumes/<name>` for a path on a mounted volume.
pub(super) fn volume_of(path: &Path) -> Option<PathBuf> {
    let mut components = path.strip_prefix("/Volumes").ok()?.components();
    match components.next()? {
        Component::Normal(name) => Some(Path::new("/Volumes").join(name)),
        _ => None,
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::IgnoreRuleKind;

    fn filter(roots: &[&str], patterns: &[&str]) -> EventFilter {
        let rules: Vec<IgnoreRule> = patterns
            .iter()
            .map(|pattern| IgnoreRule {
                kind: IgnoreRuleKind::Glob,
                pattern: (*pattern).to_owned(),
            })
            .collect();
        EventFilter::new(roots.iter().map(PathBuf::from).collect(), &rules).unwrap()
    }

    #[test]
    fn drops_changes_inside_ignored_folders_and_keeps_everything_else() {
        let mut filter = filter(&["/"], &["Library/**", "**/.git/**", "**/node_modules/**"]);
        for ignored in [
            "/Users/me/Library/Caches/a/b",
            "/System/Volumes/Data/Users/me/Library/x",
            "/Users/me/code/.git/index.lock",
            "/Users/me/code/node_modules",
            "/Volumes/Work/app/node_modules/x/y.js",
        ] {
            // Asked twice: the second answer comes from the folder cache.
            assert!(filter.ignores(Path::new(ignored)), "{ignored}");
            assert!(filter.ignores(Path::new(ignored)), "{ignored}");
        }
        for kept in [
            "/",
            "/Users/me/notes.txt",
            "/Applications/New.app",
            "/Volumes/Work",
            "/Volumes/Work/new.txt",
            // They change what is ignored.
            "/Users/me/code/.git/info/exclude",
            "/Users/me/.config/git/ignore",
        ] {
            assert!(!filter.ignores(Path::new(kept)), "{kept}");
        }
    }

    #[test]
    fn keeps_a_path_that_any_source_would_still_index() {
        // Ignored below `/`, but `/Users/me/Library/Notes` is its own source.
        let mut nested = filter(&["/", "/Users/me/Library/Notes"], &["Library/**"]);
        assert!(!nested.ignores(Path::new("/Users/me/Library/Notes/today.md")));
        assert!(nested.ignores(Path::new("/Users/me/Library/Other/today.md")));
        // The ignored folder above that source can stand for changes in it.
        assert!(!nested.ignores(Path::new("/Users/me/Library")));
        // A rule anchored to the disk's root does not speak for a volume.
        let mut volumes = filter(&["/"], &["Volumes/Work/**"]);
        assert!(!volumes.ignores(Path::new("/Volumes/Work/new.txt")));
        // Outside every source nothing is known, so nothing is dropped.
        let mut elsewhere = filter(&["/Users/me"], &["**/*"]);
        assert!(!elsewhere.ignores(Path::new("/opt/tool")));
    }
}
