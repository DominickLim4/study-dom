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

/// Moves `from` to `to` on the same volume; fails with `AlreadyExists` when something is at `to`.
#[cfg(target_os = "macos")]
pub fn move_no_replace(from: &Path, to: &Path) -> io::Result<()> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;

    let c_path = |path: &Path| {
        CString::new(path.as_os_str().as_bytes())
            .map_err(|_| io::Error::from(io::ErrorKind::InvalidInput))
    };
    let (c_from, c_to) = (c_path(from)?, c_path(to)?);
    // RENAME_EXCL: the system refuses when the destination exists, in the same step as the move.
    // SAFETY: both strings are NUL-terminated and outlive the call.
    let moved = unsafe { libc::renamex_np(c_from.as_ptr(), c_to.as_ptr(), libc::RENAME_EXCL) };
    if moved == 0 {
        return Ok(());
    }
    let error = io::Error::last_os_error();
    if error.kind() == io::ErrorKind::AlreadyExists && same_entry(from, to) {
        // Only the letter case or the Unicode form of the name changes, on a volume that takes
        // both spellings for one name: what is "at the destination" is the entry being moved.
        return std::fs::rename(from, to);
    }
    Err(error)
}

/// Whether two names reach one directory entry: the same file, and a file with no other name
/// (a second hard link is a second entry). Folders have no hard links on APFS.
#[cfg(target_os = "macos")]
fn same_entry(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (std::fs::symlink_metadata(a), std::fs::symlink_metadata(b)) {
        (Ok(a), Ok(b)) => {
            a.dev() == b.dev() && a.ino() == b.ino() && (a.is_dir() || a.nlink() == 1)
        }
        _ => false,
    }
}

/// Elsewhere (never shipped): a check, then the move.
#[cfg(not(any(windows, target_os = "macos")))]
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
    fn changes_only_the_unicode_form_of_a_name() {
        // A name a Mac stored decomposed, given the composed form the vault uses: on APFS the two
        // spellings are one name, as letter case is.
        let dir = fresh_dir("move-form");
        let decomposed = "A\u{301}rvore.md";
        let composed = "\u{c1}rvore.md";
        fs::write(dir.join(decomposed), "n").unwrap();
        move_no_replace(&dir.join(decomposed), &dir.join(composed)).unwrap();
        let names: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(names, [composed]);
        assert_eq!(fs::read_to_string(dir.join(composed)).unwrap(), "n");
    }

    #[test]
    fn two_moves_racing_to_one_free_name_never_replace_each_other() {
        // A check and then a move lets both moves see the name free and the second replace the
        // first; a move that refuses in the same step as it moves lets exactly one through.
        let dir = fresh_dir("move-race");
        for round in 0..200 {
            let target = dir.join(format!("nota-{round}.md"));
            let sources: Vec<PathBuf> = (0..4)
                .map(|n| {
                    let source = dir.join(format!(".{round}-{n}.tmp"));
                    fs::write(&source, format!("{n}")).unwrap();
                    source
                })
                .collect();
            let barrier = std::sync::Arc::new(std::sync::Barrier::new(sources.len()));
            let moved: Vec<bool> = sources
                .iter()
                .cloned()
                .map(|source| {
                    let (barrier, target) = (barrier.clone(), target.clone());
                    std::thread::spawn(move || {
                        barrier.wait();
                        move_no_replace(&source, &target).is_ok()
                    })
                })
                .collect::<Vec<_>>()
                .into_iter()
                .map(|thread| thread.join().unwrap())
                .collect();
            assert_eq!(moved.iter().filter(|ok| **ok).count(), 1, "round {round}");
            let winner = moved.iter().position(|ok| *ok).unwrap();
            assert_eq!(fs::read_to_string(&target).unwrap(), format!("{winner}"));
            for (n, source) in sources.iter().enumerate() {
                assert_eq!(source.exists(), n != winner, "round {round}, source {n}");
            }
        }
    }

    #[cfg(unix)]
    #[test]
    fn never_replaces_a_link_at_the_destination() {
        let dir = fresh_dir("move-link");
        fs::write(dir.join("a.md"), "mine").unwrap();
        std::os::unix::fs::symlink(dir.join("nowhere"), dir.join("b.md")).unwrap();
        let error = move_no_replace(&dir.join("a.md"), &dir.join("b.md")).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert!(fs::symlink_metadata(dir.join("b.md"))
            .unwrap()
            .file_type()
            .is_symlink());
    }

    #[cfg(unix)]
    #[test]
    fn never_takes_a_second_link_to_the_same_file_for_the_same_name() {
        // Two names of one file (a hard link) are two entries: moving one onto the other is
        // refused, where the system's own rename would report success and change nothing.
        let dir = fresh_dir("move-hardlink");
        fs::write(dir.join("a.md"), "one file").unwrap();
        fs::hard_link(dir.join("a.md"), dir.join("b.md")).unwrap();
        let error = move_no_replace(&dir.join("a.md"), &dir.join("b.md")).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert!(dir.join("a.md").exists() && dir.join("b.md").exists());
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
