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
    move_no_replace_with(from, to, rename_exclusive)
}

/// The system's move that refuses when the destination exists, in the same step as the move.
#[cfg(target_os = "macos")]
fn rename_exclusive(from: &Path, to: &Path) -> io::Result<()> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;

    let c_path = |path: &Path| {
        CString::new(path.as_os_str().as_bytes())
            .map_err(|_| io::Error::from(io::ErrorKind::InvalidInput))
    };
    let (c_from, c_to) = (c_path(from)?, c_path(to)?);
    // SAFETY: both strings are NUL-terminated and outlive the call.
    let moved = unsafe { libc::renamex_np(c_from.as_ptr(), c_to.as_ptr(), libc::RENAME_EXCL) };
    if moved == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

/// The move, given the system's exclusive rename (a parameter, so a test can stand in for a
/// volume that lacks it).
#[cfg(target_os = "macos")]
fn move_no_replace_with(
    from: &Path,
    to: &Path,
    exclusive: impl Fn(&Path, &Path) -> io::Result<()>,
) -> io::Result<()> {
    match exclusive(from, to) {
        Ok(()) => Ok(()),
        // FAT32 and exFAT (a pen drive) have no exclusive rename (measured: ENOTSUP for files and
        // folders alike).
        Err(error) if error.raw_os_error() == Some(libc::ENOTSUP) => {
            move_over_placeholder(from, to)
        }
        Err(error) => rename_if_same_entry(from, to, error),
    }
}

/// After the system said something is at `to`: when only the letter case or the Unicode form of
/// the name changes, on a volume that takes both spellings for one name, what is "at the
/// destination" is the entry being moved, and the plain rename does what was asked.
#[cfg(target_os = "macos")]
fn rename_if_same_entry(from: &Path, to: &Path, error: io::Error) -> io::Result<()> {
    if error.kind() == io::ErrorKind::AlreadyExists && same_entry(from, to) {
        std::fs::rename(from, to)
    } else {
        Err(error)
    }
}

/// A move that never replaces, on a volume without an exclusive rename: the destination name is
/// first taken in a step that refuses when it exists (a new empty file for a file, a new empty
/// folder for a folder), then the entry is moved over that placeholder, which only this move made.
/// Two such moves racing to one name: one makes the placeholder, the other is refused. If the move
/// fails, the placeholder is removed (when it still is the one made here).
#[cfg(target_os = "macos")]
fn move_over_placeholder(from: &Path, to: &Path) -> io::Result<()> {
    use std::os::unix::fs::MetadataExt;

    let folder = std::fs::symlink_metadata(from)?.is_dir();
    // The placeholder's identity, read from what was just made, to remove only it on failure.
    let reserved = if folder {
        std::fs::create_dir(to).map(|()| std::fs::symlink_metadata(to).ok())
    } else {
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(to)
            .map(|file| file.metadata().ok())
    };
    let placeholder = match reserved {
        Ok(placeholder) => placeholder,
        Err(error) => return rename_if_same_entry(from, to, error),
    };
    let moved = std::fs::rename(from, to);
    if moved.is_err() {
        let still_ours = match &placeholder {
            Some(placeholder) => std::fs::symlink_metadata(to)
                .is_ok_and(|now| now.dev() == placeholder.dev() && now.ino() == placeholder.ino()),
            // A folder whose identity could not be read: removing it takes it only while empty.
            None => folder,
        };
        if still_ours {
            let _ = if folder {
                std::fs::remove_dir(to)
            } else {
                std::fs::remove_file(to)
            };
        }
    }
    moved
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

    /// What a move that never replaces must do in `dir`, whatever the volume: a file and a folder
    /// to a free name, a name already taken refused and left as it was, a name that changes only
    /// in letter case, and several moves racing to one free name of which exactly one lands.
    #[cfg(target_os = "macos")]
    fn moves_as_promised(dir: &Path, rounds: usize, mv: fn(&Path, &Path) -> io::Result<()>) {
        fs::write(dir.join("a.md"), "a").unwrap();
        mv(&dir.join("a.md"), &dir.join("b.md")).unwrap();
        assert_eq!(fs::read_to_string(dir.join("b.md")).unwrap(), "a");
        assert!(!dir.join("a.md").exists());

        fs::create_dir(dir.join("notes")).unwrap();
        fs::write(dir.join("notes").join("c.md"), "c").unwrap();
        mv(&dir.join("notes"), &dir.join("arquivo")).unwrap();
        assert_eq!(
            fs::read_to_string(dir.join("arquivo").join("c.md")).unwrap(),
            "c"
        );
        assert!(!dir.join("notes").exists());

        fs::write(dir.join("mine.md"), "mine").unwrap();
        fs::write(dir.join("theirs.md"), "theirs").unwrap();
        let error = mv(&dir.join("mine.md"), &dir.join("theirs.md")).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists, "{error}");
        assert_eq!(fs::read_to_string(dir.join("theirs.md")).unwrap(), "theirs");
        assert_eq!(fs::read_to_string(dir.join("mine.md")).unwrap(), "mine");

        fs::create_dir(dir.join("x")).unwrap();
        fs::create_dir(dir.join("y")).unwrap();
        fs::write(dir.join("y").join("kept.md"), "kept").unwrap();
        let error = mv(&dir.join("x"), &dir.join("y")).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists, "{error}");
        assert!(dir.join("x").is_dir());
        assert_eq!(
            fs::read_to_string(dir.join("y").join("kept.md")).unwrap(),
            "kept"
        );
        // An empty folder is someone's folder too.
        fs::create_dir(dir.join("empty")).unwrap();
        assert!(mv(&dir.join("x"), &dir.join("empty")).is_err());
        assert!(dir.join("x").is_dir());

        let case = dir.join("case");
        fs::create_dir(&case).unwrap();
        fs::write(case.join("nota.md"), "n").unwrap();
        mv(&case.join("nota.md"), &case.join("Nota.md")).unwrap();
        fs::create_dir(case.join("pasta")).unwrap();
        mv(&case.join("pasta"), &case.join("Pasta")).unwrap();
        let mut names: Vec<_> = fs::read_dir(&case)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .filter(|name| !name.starts_with("._"))
            .collect();
        names.sort();
        assert_eq!(names, ["Nota.md", "Pasta"]);
        assert_eq!(fs::read_to_string(case.join("Nota.md")).unwrap(), "n");

        let race = dir.join("race");
        fs::create_dir(&race).unwrap();
        for round in 0..rounds {
            let target = race.join(format!("nota-{round}.md"));
            let sources: Vec<PathBuf> = (0..4)
                .map(|n| {
                    let source = race.join(format!(".{round}-{n}.tmp"));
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
                        mv(&source, &target).is_ok()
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

    /// The move on a volume whose exclusive rename answers ENOTSUP, wherever the test runs.
    #[cfg(target_os = "macos")]
    fn move_where_unsupported(from: &Path, to: &Path) -> io::Result<()> {
        move_no_replace_with(from, to, |_, _| {
            Err(io::Error::from_raw_os_error(libc::ENOTSUP))
        })
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn without_an_exclusive_rename_still_never_replaces() {
        let dir = fresh_dir("move-unsupported");
        moves_as_promised(&dir, 200, move_where_unsupported);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn without_an_exclusive_rename_leaves_no_placeholder_when_the_move_fails() {
        // A folder cannot move into itself: the name is reserved, then the move fails.
        let dir = fresh_dir("move-unsupported-fail");
        fs::create_dir(dir.join("a")).unwrap();
        assert!(move_where_unsupported(&dir.join("a"), &dir.join("a").join("b")).is_err());
        assert_eq!(fs::read_dir(dir.join("a")).unwrap().count(), 0);
        // A file that is not there: nothing is reserved for it.
        assert!(move_where_unsupported(&dir.join("gone.md"), &dir.join("c.md")).is_err());
        assert!(!dir.join("c.md").exists());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn without_an_exclusive_rename_changes_only_the_unicode_form_of_a_name() {
        let dir = fresh_dir("move-unsupported-form");
        let (decomposed, composed) = ("A\u{301}rvore.md", "\u{c1}rvore.md");
        fs::write(dir.join(decomposed), "n").unwrap();
        move_where_unsupported(&dir.join(decomposed), &dir.join(composed)).unwrap();
        assert_eq!(fs::read_to_string(dir.join(composed)).unwrap(), "n");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
    }

    /// A disk image of `format`, mounted; detached and deleted when dropped. It lives in the
    /// system's temporary folder: the system's disk image helper may not read the person's
    /// Documents folder (where the other test folders are), and then finds nothing to mount.
    #[cfg(target_os = "macos")]
    struct MountedImage {
        dir: PathBuf,
        mount: PathBuf,
    }

    #[cfg(target_os = "macos")]
    impl MountedImage {
        fn new(format: &str) -> MountedImage {
            let dir = std::env::temp_dir().join(format!(
                "study-dom-rs-volume-{}-{}",
                std::process::id(),
                format.replace(' ', "-")
            ));
            let _ = fs::remove_dir_all(&dir);
            let image = dir.join("volume.dmg");
            let mount = dir.join("mounted");
            fs::create_dir_all(&mount).unwrap();
            let run = |args: &[&std::ffi::OsStr]| {
                let output = std::process::Command::new("hdiutil")
                    .args(args)
                    .output()
                    .unwrap();
                assert!(
                    output.status.success(),
                    "hdiutil {args:?}: {}",
                    String::from_utf8_lossy(&output.stderr)
                );
            };
            // 100 MB: FAT32 refuses a smaller volume.
            run(&[
                "create".as_ref(),
                "-size".as_ref(),
                "100m".as_ref(),
                "-fs".as_ref(),
                format.as_ref(),
                "-volname".as_ref(),
                "STUDYDOM".as_ref(),
                image.as_os_str(),
            ]);
            run(&[
                "attach".as_ref(),
                "-nobrowse".as_ref(),
                "-mountpoint".as_ref(),
                mount.as_os_str(),
                image.as_os_str(),
            ]);
            MountedImage { dir, mount }
        }
    }

    #[cfg(target_os = "macos")]
    impl Drop for MountedImage {
        fn drop(&mut self) {
            let detached = std::process::Command::new("hdiutil")
                .args(["detach".as_ref(), "-force".as_ref(), self.mount.as_os_str()])
                .output()
                .is_ok_and(|output| output.status.success());
            // Never delete through a volume still mounted there.
            if detached {
                let _ = fs::remove_dir_all(&self.dir);
            }
        }
    }

    /// FAT32 and exFAT (a pen drive) have no exclusive rename: `renamex_np(RENAME_EXCL)` answers
    /// ENOTSUP there. Mounts real disk images, so it runs only when asked:
    /// `cargo test -- --ignored on_volumes_without_an_exclusive_rename`.
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "mounts disk images with hdiutil"]
    fn on_volumes_without_an_exclusive_rename() {
        for format in ["MS-DOS FAT32", "ExFAT"] {
            let mounted = MountedImage::new(format);
            let vault = mounted.mount.join("vault");
            fs::create_dir(&vault).unwrap();
            moves_as_promised(&vault, 50, move_no_replace);
        }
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
