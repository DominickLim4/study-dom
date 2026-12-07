//! Moving a file or folder inside the vault folder without ever replacing what is at the
//! destination. The file system plugin's rename replaces a file there, as the system's own move
//! does; a new file of the vault, and every rename the person makes, must not.

use std::io;
use std::path::{Component, Path, PathBuf};

/// `path` when it lies strictly inside one of `roots`, named plainly (no `..`), and its
/// folder really is inside that root (no junction on the way leads out of it). The refusal reads
/// "forbidden path", as the file system plugin's own refusals do.
pub fn inside(roots: &[PathBuf], path: &Path) -> Result<PathBuf, String> {
    let refuse = || format!("forbidden path: {}", path.display());
    let root = roots
        .iter()
        .find(|root| path.starts_with(root))
        .ok_or_else(refuse)?;
    let rest = path.strip_prefix(root).map_err(|_| refuse())?;
    let plain = rest.components().count() > 0
        && rest
            .components()
            .all(|part| matches!(part, Component::Normal(_)));
    if !plain {
        return Err(refuse());
    }
    let folder = path.parent().ok_or_else(refuse)?;
    let real_root = std::fs::canonicalize(root).map_err(|error| error.to_string())?;
    let real_folder = std::fs::canonicalize(folder).map_err(|error| error.to_string())?;
    if !real_folder.starts_with(&real_root) {
        return Err(refuse());
    }
    Ok(path.to_path_buf())
}

/// Moves `from` to `to` on the same drive; fails with `AlreadyExists` when something is at `to`.
#[cfg(windows)]
pub fn move_no_replace(from: &Path, to: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::MoveFileExW;

    let wide = |path: &Path| -> Vec<u16> {
        path.as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    };
    let (from, to) = (wide(from), wide(to));
    // No MOVEFILE_REPLACE_EXISTING: the system refuses when the destination exists, in the same
    // step as the move. No MOVEFILE_COPY_ALLOWED: a move inside one folder never copies.
    // SAFETY: both strings are NUL-terminated and outlive the call.
    let moved = unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0) };
    if moved == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

/// Elsewhere (never shipped): a check, then the move.
#[cfg(not(windows))]
pub fn move_no_replace(from: &Path, to: &Path) -> io::Result<()> {
    if std::fs::symlink_metadata(to).is_ok() {
        return Err(io::Error::from(io::ErrorKind::AlreadyExists));
    }
    std::fs::rename(from, to)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::folder_checks::tests::fresh_dir;
    use std::fs;

    #[test]
    fn moves_a_file_and_a_folder_to_a_free_name() {
        let dir = fresh_dir("move");
        fs::write(dir.join("a.md"), "a").unwrap();
        move_no_replace(&dir.join("a.md"), &dir.join("b.md")).unwrap();
        assert_eq!(fs::read_to_string(dir.join("b.md")).unwrap(), "a");
        assert!(!dir.join("a.md").exists());

        fs::create_dir(dir.join("notes")).unwrap();
        fs::write(dir.join("notes").join("c.md"), "c").unwrap();
        move_no_replace(&dir.join("notes"), &dir.join("arquivo")).unwrap();
        assert!(dir.join("arquivo").join("c.md").exists());
    }

    #[test]
    fn never_replaces_a_file_or_folder_at_the_destination() {
        let dir = fresh_dir("move-refuse");
        fs::write(dir.join("a.md"), "mine").unwrap();
        fs::write(dir.join("b.md"), "theirs").unwrap();
        let error = move_no_replace(&dir.join("a.md"), &dir.join("b.md")).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(fs::read_to_string(dir.join("b.md")).unwrap(), "theirs");
        assert_eq!(fs::read_to_string(dir.join("a.md")).unwrap(), "mine");

        fs::create_dir(dir.join("x")).unwrap();
        fs::create_dir(dir.join("y")).unwrap();
        assert!(move_no_replace(&dir.join("x"), &dir.join("y")).is_err());
        assert!(dir.join("x").is_dir());
    }

    #[test]
    fn changes_only_the_letter_case_of_a_name() {
        let dir = fresh_dir("move-case");
        fs::write(dir.join("nota.md"), "n").unwrap();
        move_no_replace(&dir.join("nota.md"), &dir.join("Nota.md")).unwrap();
        let names: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(names, ["Nota.md"]);
    }

    #[test]
    fn accepts_only_plain_paths_inside_a_root() {
        let root = fresh_dir("inside");
        fs::create_dir(root.join("notes")).unwrap();
        let roots = [root.to_path_buf()];
        assert!(inside(&roots, &root.join("notes").join("a.md")).is_ok());
        assert!(inside(&roots, &root.join("a.md")).is_ok());

        assert!(inside(&roots, &root).is_err());
        assert!(inside(&roots, &root.join("..").join("a.md")).is_err());
        assert!(inside(&roots, &root.join("notes").join("..").join("..").join("x")).is_err());
        let sibling = PathBuf::from(format!("{}-evil", root.display())).join("a.md");
        assert!(inside(&roots, &sibling).is_err());
        assert!(inside(&[], &root.join("a.md")).is_err());
        assert!(inside(&roots, Path::new(r"C:\Windows\win.ini")).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn refuses_a_path_through_a_junction_that_leads_out() {
        let root = fresh_dir("inside-junction");
        let outside = fresh_dir("outside");
        let _link = crate::folder_checks::tests::junction(&root.join("link"), &outside);
        let roots = [root.to_path_buf()];
        let error = inside(&roots, &root.join("link").join("a.md")).unwrap_err();
        assert!(error.contains("forbidden path"), "{error}");
    }
}
