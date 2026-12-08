//! Which folders the vault may live in. The page never names one by itself: a folder comes from
//! the system's dialog or from the app's own record of the folder in use, and even then it is
//! checked here before the file system scope lets the page reach it.

use std::fs;
use std::io::ErrorKind;
use std::path::{Component, Path};

/// Why a folder cannot hold the vault.
#[derive(Debug, PartialEq, Eq)]
pub enum Refusal {
    /// A whole drive (a pen drive, C:\, a disk mounted on a Mac): the scope would cover
    /// everything on it.
    Drive,
    /// The person's home folder itself, or a folder of the system (macOS): the scope would reach
    /// the system's or other apps' files.
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    System,
    /// Not a plain folder the app can read: a link, a junction, a file, a path with `..`, or a
    /// folder the system refuses to show.
    Unusable,
    /// Nothing is there now (moved away, or the drive of a sync service not mounted yet).
    Missing,
}

/// Files the systems make in folders by themselves (Windows: Explorer's settings and picture
/// previews; macOS: Finder's settings and a folder's localized name); they do not make a folder
/// less empty. Compared without case.
const SYSTEM_CLUTTER: [&str; 4] = ["desktop.ini", "thumbs.db", ".ds_store", ".localized"];

/// Whether `name` is a file a system makes in folders by itself. Also: the attributes macOS keeps
/// beside each file on a disk that cannot hold them ("._name", on a pen drive or a network
/// folder), and a folder's custom icon ("Icon" and a carriage return).
pub fn is_system_clutter(name: &str) -> bool {
    SYSTEM_CLUTTER.contains(&name.to_lowercase().as_str())
        || name.starts_with("._")
        || name == "Icon\r"
}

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
    #[cfg(target_os = "macos")]
    {
        if is_mount_point(&real) {
            return Err(Refusal::Drive);
        }
        let home = std::env::var_os("HOME").and_then(|home| fs::canonicalize(home).ok());
        if protected_on_macos(&real, home.as_deref()) {
            return Err(Refusal::System);
        }
    }
    Ok(())
}

/// The folder a disk is mounted on (a pen drive, a disk image, a network share): its device
/// differs from its parent's. (The system's own volumes share one device number, see
/// protected_on_macos for those.)
#[cfg(target_os = "macos")]
fn is_mount_point(real: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    let Some(parent) = real.parent() else {
        return true;
    };
    match (fs::metadata(real), fs::metadata(parent)) {
        (Ok(folder), Ok(parent)) => folder.dev() != parent.dev(),
        _ => true,
    }
}

/// Folders of a Mac the vault never lives in, by their real path: the system's own (and
/// everything below them), the folders that hold the people's and the disks' folders, the home
/// folder itself, and its Library, apart from the folders of sync services inside it (Google
/// Drive and iCloud Drive keep their folders there).
#[cfg(any(target_os = "macos", test))]
fn protected_on_macos(real: &Path, home: Option<&Path>) -> bool {
    const SYSTEM_TREES: [&str; 9] = [
        "/System",
        "/Library",
        "/Applications",
        "/private",
        "/usr",
        "/bin",
        "/sbin",
        "/dev",
        "/opt",
    ];
    const HOLDERS: [&str; 3] = ["/", "/Users", "/Volumes"];
    if SYSTEM_TREES.iter().any(|tree| real.starts_with(tree))
        || HOLDERS.iter().any(|holder| real == Path::new(holder))
    {
        return true;
    }
    let Some(home) = home else {
        return false;
    };
    if real == home {
        return true;
    }
    let library = home.join("Library");
    if !real.starts_with(&library) {
        return false;
    }
    let synced = ["CloudStorage", "Mobile Documents"]
        .iter()
        .map(|name| library.join(name))
        .any(|holder| real.starts_with(&holder) && real != holder);
    !synced
}

/// What a folder holds: "empty", "vault" (has `.studydom/vault.json`, a plain file) or "other".
/// The files the systems keep in folders by themselves do not count.
pub fn contents(path: &Path) -> Result<&'static str, Refusal> {
    let entries = fs::read_dir(path).map_err(|_| Refusal::Unusable)?;
    let mut empty = true;
    for entry in entries {
        let entry = entry.map_err(|_| Refusal::Unusable)?;
        if !is_system_clutter(&entry.file_name().to_string_lossy()) {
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

    /// Where test folders go: the system's temporary folder; on a Mac, the build's own folder,
    /// because the temporary one is a system folder (under /private) the vault never lives in.
    fn test_folders() -> PathBuf {
        if cfg!(target_os = "macos") {
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("target")
                .join("test-folders")
        } else {
            std::env::temp_dir()
        }
    }

    /// A new empty folder for a test.
    pub fn fresh_dir(label: &str) -> TempDir {
        let n = NEXT.fetch_add(1, Ordering::SeqCst);
        let dir = test_folders().join(format!("study-dom-rs-{label}-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        TempDir(dir)
    }

    /// A junction, removed (the link alone, never what it points to) when dropped.
    #[cfg(windows)]
    pub struct Junction(PathBuf);

    #[cfg(windows)]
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

    #[cfg(windows)]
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
    fn counts_a_folder_with_only_files_the_systems_make_as_empty() {
        let dir = fresh_dir("contents");
        assert_eq!(contents(&dir), Ok("empty"));
        fs::write(dir.join("desktop.ini"), "x").unwrap();
        fs::write(dir.join("Thumbs.db"), "x").unwrap();
        fs::write(dir.join(".DS_Store"), "x").unwrap();
        fs::write(dir.join(".localized"), "x").unwrap();
        fs::write(dir.join("._notes.txt"), "x").unwrap();
        if cfg!(unix) {
            fs::write(dir.join("Icon\r"), "x").unwrap();
        }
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
        let drive = if cfg!(windows) { r"C:\" } else { "/" };
        assert!(!restorable(Path::new(drive)));
        assert!(!restorable(&Path::new(drive).join("..")));
    }

    #[test]
    fn keeps_the_vault_out_of_the_folders_of_a_mac_system() {
        let home = Path::new("/Users/ana");
        let refused = [
            "/",
            "/Users",
            "/Volumes",
            "/System",
            "/System/Volumes/Data",
            "/Library/Application Support",
            "/Applications",
            "/private/tmp/cofre",
            "/private/var/folders/xy/T/cofre",
            "/usr/local/cofre",
            "/opt/homebrew",
            "/Users/ana",
            "/Users/ana/Library",
            "/Users/ana/Library/Application Support/io.github.dominicklim4.studydom",
            "/Users/ana/Library/CloudStorage",
            "/Users/ana/Library/Mobile Documents",
        ];
        for path in refused {
            assert!(protected_on_macos(Path::new(path), Some(home)), "{path}");
        }
        let accepted = [
            "/Users/ana/Documents/Estudos",
            "/Users/ana/Desktop/cofre",
            "/Users/ana/Library/CloudStorage/GoogleDrive-ana@example.com/Meu Drive/Estudos",
            "/Users/ana/Library/Mobile Documents/com~apple~CloudDocs/Estudos",
            "/Users/bia/Documents/cofre",
            "/Volumes/Pendrive/Estudos",
        ];
        for path in accepted {
            assert!(!protected_on_macos(Path::new(path), Some(home)), "{path}");
        }
        // Without a known home folder the system's folders are still refused.
        assert!(protected_on_macos(Path::new("/System/Library"), None));
        assert!(!protected_on_macos(Path::new("/Users/ana/Documents"), None));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn refuses_the_root_the_home_folder_and_system_folders_on_a_mac() {
        assert_eq!(check_folder(Path::new("/")), Err(Refusal::Drive));
        assert_eq!(check_folder(Path::new("/Users")), Err(Refusal::System));
        assert_eq!(
            check_folder(Path::new("/System/Library")),
            Err(Refusal::System)
        );
        // /tmp is a link to /private/tmp: a link itself is unusable.
        assert_eq!(check_folder(Path::new("/tmp")), Err(Refusal::Unusable));
        assert_eq!(
            check_folder(Path::new("/private/tmp")),
            Err(Refusal::System)
        );
        let home = std::env::var_os("HOME").expect("a home folder");
        assert_eq!(check_folder(Path::new(&home)), Err(Refusal::System));
        assert_eq!(
            check_folder(&Path::new(&home).join("Library")),
            Err(Refusal::System)
        );
        assert_eq!(check_folder(Path::new("/..")), Err(Refusal::Unusable));
        assert_eq!(check_folder(Path::new("relative")), Err(Refusal::Unusable));
    }

    #[cfg(unix)]
    #[test]
    fn refuses_a_link_even_to_a_plain_folder() {
        let dir = fresh_dir("symlink");
        let target = dir.join("real");
        fs::create_dir(&target).unwrap();
        std::os::unix::fs::symlink(&target, dir.join("link")).unwrap();
        assert_eq!(check_folder(&dir.join("link")), Err(Refusal::Unusable));
        std::os::unix::fs::symlink("/", dir.join("to-root")).unwrap();
        assert_eq!(check_folder(&dir.join("to-root")), Err(Refusal::Unusable));
        // A folder below a link is reached through its real path, and checked there.
        assert_eq!(check_folder(&dir.join("link")), Err(Refusal::Unusable));
    }

    /// A disk image mounted on a folder of the test, detached when dropped.
    #[cfg(target_os = "macos")]
    struct Mounted(PathBuf);

    #[cfg(target_os = "macos")]
    impl Drop for Mounted {
        fn drop(&mut self) {
            let _ = Command::new("hdiutil")
                .args(["detach", "-force"])
                .arg(&self.0)
                .output();
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn refuses_a_mounted_disk_but_not_a_folder_on_it() {
        let dir = fresh_dir("mount");
        let image = dir.join("disk.dmg");
        let made = Command::new("hdiutil")
            .args([
                "create", "-quiet", "-size", "2m", "-fs", "APFS", "-volname", "Pendrive",
            ])
            .arg(&image)
            .status()
            .unwrap();
        assert!(made.success(), "hdiutil create failed");
        let point = dir.join("Pendrive");
        fs::create_dir(&point).unwrap();
        let attached = Command::new("hdiutil")
            .args(["attach", "-quiet", "-nobrowse", "-mountpoint"])
            .arg(&point)
            .arg(&image)
            .status()
            .unwrap();
        assert!(attached.success(), "hdiutil attach failed");
        let _mounted = Mounted(point.clone());
        assert_eq!(check_folder(&point), Err(Refusal::Drive));
        fs::create_dir(point.join("Estudos")).unwrap();
        assert_eq!(check_folder(&point.join("Estudos")), Ok(()));
    }
}
