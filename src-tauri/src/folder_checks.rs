//! Which folders the vault may live in. The page never names one by itself: a folder comes from
//! the system's dialog or from the app's own record of the folder in use, and even then it is
//! checked here before the file system scope lets the page reach it.

use std::fs;
use std::io::ErrorKind;
use std::path::{Component, Path};

/// Why a folder cannot hold the vault.
#[derive(Debug, PartialEq, Eq)]
pub enum Refusal {
    /// A whole drive (a pen drive, C:\): the scope would cover everything on it.
    Drive,
    /// Not a plain folder the app can read: a link, a junction, a file, a path with `..`, or a
    /// folder the system refuses to show.
    Unusable,
    /// Nothing is there now (moved away, or the drive of a sync service not mounted yet).
    Missing,
}

/// Files Windows makes in folders by itself; they do not make a folder less empty.
const SYSTEM_CLUTTER: [&str; 2] = ["desktop.ini", "thumbs.db"];

/// A path the vault folder may be at: absolute, without `..`, and not a drive. (A `.` inside a
/// path is dropped when it is read, by Rust and by Windows alike: it names the same folder.)
fn plain_path(path: &Path) -> Result<(), Refusal> {
    if !path.is_absolute() {
        return Err(Refusal::Unusable);
    }
    let lexical = path
        .components()
        .all(|part| !matches!(part, Component::CurDir | Component::ParentDir));
    if !lexical {
        return Err(Refusal::Unusable);
    }
    if path.parent().is_none() {
        return Err(Refusal::Drive);
    }
    Ok(())
}

/// Checks that `path` is a plain folder that is not a whole drive. The folder itself must not be
/// a link or a junction; the folders above it may be (a user folder moved to another drive), and
/// the drive check is made on the real path behind them, so a link to a drive is refused too.
pub fn check_folder(path: &Path) -> Result<(), Refusal> {
    plain_path(path)?;
    let meta = match fs::symlink_metadata(path) {
        Ok(meta) => meta,
        Err(error) if error.kind() == ErrorKind::NotFound => return Err(Refusal::Missing),
        Err(_) => return Err(Refusal::Unusable),
    };
    // On Windows a junction counts as a link here, as a symbolic link does.
    if meta.file_type().is_symlink() || !meta.is_dir() {
        return Err(Refusal::Unusable);
    }
    let real = fs::canonicalize(path).map_err(|_| Refusal::Unusable)?;
    if real.parent().is_none() {
        return Err(Refusal::Drive);
    }
    Ok(())
}

/// What a folder holds: "empty", "vault" (has `.studydom/vault.json`, a plain file) or "other".
/// The files Windows keeps in folders by itself do not count.
pub fn contents(path: &Path) -> Result<&'static str, Refusal> {
    let entries = fs::read_dir(path).map_err(|_| Refusal::Unusable)?;
    let mut empty = true;
    for entry in entries {
        let entry = entry.map_err(|_| Refusal::Unusable)?;
        let name = entry.file_name().to_string_lossy().to_lowercase();
        if !SYSTEM_CLUTTER.contains(&name.as_str()) {
            empty = false;
            break;
        }
    }
    if empty {
        return Ok("empty");
    }
    let vault_info = path.join(".studydom").join("vault.json");
    let is_vault = fs::symlink_metadata(vault_info).is_ok_and(|meta| meta.is_file());
    Ok(if is_vault { "vault" } else { "other" })
}

/// Whether the folder recorded as the one in use may enter the scope at start: a vault folder that
/// passes the checks, or one missing for now (it is checked again when the page asks for it).
pub fn restorable(path: &Path) -> bool {
    match check_folder(path) {
        Ok(()) => contents(path) == Ok("vault"),
        Err(Refusal::Missing) => true,
        Err(_) => false,
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::process::Command;
    use std::sync::atomic::{AtomicUsize, Ordering};

    static NEXT: AtomicUsize = AtomicUsize::new(0);

    /// A folder of a test, removed with what is in it when dropped.
    pub struct TempDir(PathBuf);

    impl std::ops::Deref for TempDir {
        type Target = PathBuf;
        fn deref(&self) -> &PathBuf {
            &self.0
        }
    }

    impl AsRef<Path> for TempDir {
        fn as_ref(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// A new empty folder under the system's temporary folder.
    pub fn fresh_dir(label: &str) -> TempDir {
        let n = NEXT.fetch_add(1, Ordering::SeqCst);
        let dir =
            std::env::temp_dir().join(format!("study-dom-rs-{label}-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        TempDir(dir)
    }

    /// A junction, removed (the link alone, never what it points to) when dropped.
    pub struct Junction(PathBuf);

    impl Drop for Junction {
        fn drop(&mut self) {
            let _ = fs::remove_dir(&self.0);
        }
    }

    /// A junction at `link` to `target`; junctions need no special rights on Windows.
    #[cfg(windows)]
    #[must_use]
    pub fn junction(link: &Path, target: &Path) -> Junction {
        let status = Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(link)
            .arg(target)
            .output()
            .unwrap()
            .status;
        assert!(status.success(), "mklink /J failed");
        Junction(link.to_path_buf())
    }

    fn make_vault(dir: &Path) {
        fs::create_dir_all(dir.join(".studydom")).unwrap();
        fs::write(dir.join(".studydom").join("vault.json"), "{}").unwrap();
    }

    #[test]
    fn accepts_a_plain_folder() {
        let dir = fresh_dir("plain");
        assert_eq!(check_folder(&dir), Ok(()));
    }

    #[test]
    fn refuses_a_whole_drive_however_it_is_written() {
        assert_eq!(check_folder(Path::new(r"C:\")), Err(Refusal::Drive));
        assert_eq!(check_folder(Path::new(r"\\?\C:\")), Err(Refusal::Drive));
        // Climbing out of a folder is refused before anything else.
        assert_eq!(check_folder(Path::new(r"C:\..")), Err(Refusal::Unusable));
        assert_eq!(
            check_folder(Path::new(r"C:\Windows\..")),
            Err(Refusal::Unusable)
        );
        assert_eq!(check_folder(Path::new("relative")), Err(Refusal::Unusable));
    }

    #[cfg(windows)]
    #[test]
    fn refuses_a_junction_even_to_a_plain_folder() {
        let dir = fresh_dir("junction");
        let target = dir.join("real");
        fs::create_dir(&target).unwrap();
        let link = dir.join("link");
        let _link = junction(&link, &target);
        assert_eq!(check_folder(&link), Err(Refusal::Unusable));

        let to_drive = dir.join("drive");
        let _to_drive = junction(&to_drive, Path::new(r"C:\"));
        assert_eq!(check_folder(&to_drive), Err(Refusal::Unusable));
    }

    #[test]
    fn tells_a_missing_folder_from_a_file() {
        let dir = fresh_dir("missing");
        assert_eq!(check_folder(&dir.join("gone")), Err(Refusal::Missing));
        fs::write(dir.join("file"), "x").unwrap();
        assert_eq!(check_folder(&dir.join("file")), Err(Refusal::Unusable));
    }

    #[test]
    fn counts_a_folder_with_only_windows_files_as_empty() {
        let dir = fresh_dir("contents");
        assert_eq!(contents(&dir), Ok("empty"));
        fs::write(dir.join("desktop.ini"), "x").unwrap();
        fs::write(dir.join("Thumbs.db"), "x").unwrap();
        assert_eq!(contents(&dir), Ok("empty"));
        fs::write(dir.join("notes.txt"), "x").unwrap();
        assert_eq!(contents(&dir), Ok("other"));
    }

    #[test]
    fn recognizes_a_vault_only_by_its_info_file() {
        let dir = fresh_dir("vault");
        make_vault(&dir);
        assert_eq!(contents(&dir), Ok("vault"));

        let fake = fresh_dir("fake-vault");
        fs::create_dir_all(fake.join(".studydom").join("vault.json")).unwrap();
        assert_eq!(contents(&fake), Ok("other"));
    }

    #[test]
    fn restores_only_a_vault_or_a_folder_missing_for_now() {
        let vault = fresh_dir("restore-vault");
        make_vault(&vault);
        assert!(restorable(&vault));
        assert!(restorable(&vault.join("not-yet")));

        let other = fresh_dir("restore-other");
        fs::write(other.join("a.txt"), "x").unwrap();
        assert!(!restorable(&other));
        assert!(!restorable(&fresh_dir("restore-empty")));
        assert!(!restorable(Path::new(r"C:\")));
        assert!(!restorable(Path::new(r"C:\..")));
    }
}
