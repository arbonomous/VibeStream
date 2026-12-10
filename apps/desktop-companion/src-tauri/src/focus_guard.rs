use serde::Deserialize;
use std::{
    fs::File,
    io::Read,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
const MAX_AGE_MS: u64 = 650;
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Signal {
    session: String,
    generation: u64,
    safe: bool,
    at: u64,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Stamp(String, u64);
#[derive(Clone)]
pub struct FocusGuard {
    file: PathBuf,
    session: String,
}
fn read(path: &Path, now: u64) -> Option<Signal> {
    if std::fs::canonicalize(path).ok()?.as_path() != path {
        return None;
    }
    let before = std::fs::symlink_metadata(path).ok()?;
    if !before.is_file() {
        return None;
    }
    let file = File::open(path).ok()?;
    let stat = file.metadata().ok()?;
    if !stat.is_file() || stat.len() > 256 {
        return None;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if stat.nlink() != 1 || (stat.mode() & 0o077) != 0 {
            return None;
        }
    }
    let mut content = Vec::new();
    file.take(257).read_to_end(&mut content).ok()?;
    if content.len() > 256 {
        return None;
    }
    let value: Signal = serde_json::from_slice(&content).ok()?;
    if !matches!(now.checked_sub(value.at),Some(age) if age<=MAX_AGE_MS)
        || value.session.len() != 36
        || !value
            .session
            .bytes()
            .all(|b| b.is_ascii_hexdigit() || b == b'-')
    {
        return None;
    }
    Some(value)
}
fn millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}
impl FocusGuard {
    pub fn new(path: &str) -> Option<Self> {
        let file = std::fs::canonicalize(path).ok()?;
        if !Path::new(path).is_absolute()
            || file != Path::new(path)
            || file.file_name()?.to_str()? != "focus.json"
        {
            return None;
        }
        let signal = read(&file, millis())?;
        Some(Self {
            file,
            session: signal.session,
        })
    }
    pub fn current(&self) -> Option<Stamp> {
        let data = read(&self.file, millis())?;
        if !data.safe || data.session != self.session {
            return None;
        }
        Some(Stamp(data.session, data.generation))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    #[test]
    fn only_unchanged_fresh_safe_session_yields_matching_stamp() {
        let d = std::env::temp_dir().join(format!(
            "vs-focus-fixture-{}-{}",
            std::process::id(),
            millis()
        ));
        std::fs::create_dir(&d).unwrap();
        let f = std::fs::canonicalize(&d).unwrap().join("focus.json");
        let write = |epoch: u64, safe: bool, time: u64, s: &str| {
            let mut opts = std::fs::OpenOptions::new();
            opts.create(true).write(true).truncate(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                opts.mode(0o600);
            }
            write!(
                opts.open(&f).unwrap(),
                "{{\"session\":\"{s}\",\"generation\":{epoch},\"safe\":{safe},\"at\":{time}}}"
            )
            .unwrap();
        };
        let id = "01234567-0123-0123-0123-012345678901";
        write(1, true, millis(), id);
        let guard = FocusGuard::new(f.to_str().unwrap()).unwrap();
        let initial = guard.current().unwrap();
        write(1, true, millis(), id);
        assert_eq!(guard.current(), Some(initial.clone()));
        write(2, false, millis(), id);
        assert_eq!(guard.current(), None);
        write(3, true, millis(), id);
        assert_ne!(guard.current(), Some(initial));
        write(4, true, millis() - 10000, id);
        assert_eq!(guard.current(), None);
        write(4, true, millis() + 10000, id);
        assert_eq!(guard.current(), None);
        write(4, true, millis(), "aaaaaaaa-0123-0123-0123-012345678901");
        assert_eq!(guard.current(), None);
        std::fs::remove_dir_all(d).unwrap();
        assert_eq!(guard.current(), None);
    }
}
