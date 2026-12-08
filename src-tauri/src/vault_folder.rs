//! The vault folder of this computer: which folder it is, picking another one, and the file
//! system scope. A folder enters the scope only from the system's own dialog in this run of the
//! app, or as the folder recorded as the one in use; never because the page named it. Either way
//! it is checked first (see folder_checks): a plain folder, not a link or a junction, not a whole
//! drive, and, when recorded, still holding a vault. The scope then covers that folder and what is
//! below it; the plugin resolves links before it compares paths.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use crate::folder_checks::{check_folder, contents, restorable, Refusal};
use crate::vault_move::{inside, move_no_replace};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;

const POINTER_FILE: &str = "vault-folder.json";

#[derive(Default)]
pub struct VaultFolderState {
    /// The folder in use (from the pointer file at start, or chosen since).
    current: Mutex<Option<PathBuf>>,
    /// Folders the person picked in the dialog during this run, and that the scope allows.
    picked: Mutex<HashSet<PathBuf>>,
}

#[derive(Serialize)]
pub struct FolderInfo {
    path: String,
    name: String,
}

#[derive(Serialize)]
pub struct PickedFolder {
    path: String,
    name: String,
    /// "empty", "vault" (has .studydom/vault.json); refused: "other" (other files), "drive" (a
    /// whole drive), "system" (the home folder itself or a system folder of a Mac), "unusable" (a
    /// link, a junction, a folder that cannot be read).
    contents: &'static str,
}

#[derive(Serialize, Deserialize)]
struct Pointer {
    v: u32,
    path: PathBuf,
}

fn folder_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}

fn info(path: &Path) -> FolderInfo {
    FolderInfo {
        path: path.to_string_lossy().into_owned(),
        name: folder_name(path),
    }
}

fn pointer_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    Ok(dir.join(POINTER_FILE))
}

fn read_pointer<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    let text = fs::read_to_string(pointer_path(app).ok()?).ok()?;
    let pointer: Pointer = serde_json::from_str(&text).ok()?;
    (pointer.v == 1).then_some(pointer.path)
}

/// Written beside and moved over the old one: a crash leaves one pointer or the other, whole.
fn write_pointer<R: Runtime>(app: &AppHandle<R>, path: &Path) -> Result<(), String> {
    let target = pointer_path(app)?;
    let dir = target.parent().ok_or("no app data folder")?;
    fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    let text = serde_json::to_string(&Pointer {
        v: 1,
        path: path.to_path_buf(),
    })
    .map_err(|error| error.to_string())?;
    let temp = dir.join(format!("{POINTER_FILE}.tmp"));
    fs::write(&temp, text).map_err(|error| error.to_string())?;
    fs::rename(&temp, &target).map_err(|error| error.to_string())
}

/// On a Mac, the folder under its real path: the one the system's watcher reports changes under
/// (/var/… is reported as /private/var/…), so the page and the watcher name it alike. Only the
/// folders above it can be links: the folder itself, if a link, is refused by check_folder.
/// Windows keeps the path the dialog gave, as it always has.
fn real_path(path: PathBuf) -> PathBuf {
    if cfg!(target_os = "macos") {
        let lexical_ok = path
            .components()
            .all(|part| !matches!(part, std::path::Component::ParentDir));
        if lexical_ok && !fs::symlink_metadata(&path).is_ok_and(|meta| meta.is_symlink()) {
            return fs::canonicalize(&path).unwrap_or(path);
        }
    }
    path
}

fn allow<R: Runtime>(app: &AppHandle<R>, path: &Path) -> Result<(), String> {
    app.fs_scope()
        .allow_directory(path, true)
        .map_err(|error| error.to_string())
}

/// At start: the folder in the pointer is the one in use, and enters the scope when it passes the
/// checks. A folder missing now (moved, the Drive not running yet) is still the one in use; the
/// page says so, and asks again with `vault_folder_reopen` once it is back.
pub fn restore<R: Runtime>(app: &AppHandle<R>) {
    let Some(path) = read_pointer(app) else {
        return;
    };
    if !restorable(&path) {
        return;
    }
    if check_folder(&path).is_ok() && allow(app, &path).is_err() {
        return;
    }
    if let Ok(mut current) = app.state::<VaultFolderState>().current.lock() {
        *current = Some(path);
    }
}

/// Lets the page reach the folder in use again, once it is there: a folder that was missing when
/// the app started (the drive of a sync service mounts later) or that came back. Resolves whether
/// the folder is there and holds a vault.
#[tauri::command]
pub fn vault_folder_reopen<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, VaultFolderState>,
) -> Result<bool, String> {
    let current = state.current.lock().map_err(|error| error.to_string())?;
    let Some(path) = current.as_deref() else {
        return Ok(false);
    };
    if check_folder(path).is_err() || contents(path) != Ok("vault") {
        return Ok(false);
    }
    allow(&app, path)?;
    Ok(true)
}

#[tauri::command]
pub fn vault_folder_current(state: State<'_, VaultFolderState>) -> Option<FolderInfo> {
    let current = state.current.lock().ok()?;
    current.as_deref().map(info)
}

/// Opens the system's folder dialog. A folder the app could use (empty, or a vault) enters the
/// scope; another one is reported and left out.
#[tauri::command]
pub async fn vault_folder_pick<R: Runtime>(
    app: AppHandle<R>,
    window: tauri::Window<R>,
    state: State<'_, VaultFolderState>,
) -> Result<Option<PickedFolder>, String> {
    #[cfg(feature = "probe")]
    let probe_pick = crate::probe::picked_folder();
    #[cfg(not(feature = "probe"))]
    let probe_pick: Option<PathBuf> = None;
    let path = match probe_pick {
        Some(path) => path,
        None => {
            let picked = app
                .dialog()
                .file()
                .set_title("Escolher pasta do cofre")
                .set_parent(&window)
                .blocking_pick_folder();
            let Some(picked) = picked else {
                return Ok(None);
            };
            picked.into_path().map_err(|error| error.to_string())?
        }
    };
    let path = real_path(path);
    let contents = match check_folder(&path) {
        Ok(()) => contents(&path).unwrap_or("unusable"),
        Err(Refusal::Drive) => "drive",
        Err(Refusal::System) => "system",
        Err(_) => "unusable",
    };
    if contents == "empty" || contents == "vault" {
        allow(&app, &path)?;
        state
            .picked
            .lock()
            .map_err(|error| error.to_string())?
            .insert(path.clone());
    }
    Ok(Some(PickedFolder {
        name: folder_name(&path),
        path: path.to_string_lossy().into_owned(),
        contents,
    }))
}

/// Makes a picked folder, which now holds a vault, the vault folder of this computer. Resolves
/// whether the app must restart to leave the previous folder out of the scope.
#[tauri::command]
pub fn vault_folder_use<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, VaultFolderState>,
    path: String,
) -> Result<bool, String> {
    let path = PathBuf::from(path);
    let mut current = state.current.lock().map_err(|error| error.to_string())?;
    let known = state
        .picked
        .lock()
        .map_err(|error| error.to_string())?
        .contains(&path)
        || current.as_deref() == Some(path.as_path());
    if !known {
        return Err("this folder was not picked in this run of the app".into());
    }
    if check_folder(&path).is_err() || contents(&path) != Ok("vault") {
        return Err("this folder does not hold a vault".into());
    }
    write_pointer(&app, &path)?;
    let restart = current.as_deref().is_some_and(|previous| previous != path);
    *current = Some(path);
    Ok(restart)
}

/// Moves a file or folder of the vault without replacing anything at `to` (see vault_move). Both
/// paths must lie inside the folder in use or a folder picked in this run.
#[tauri::command]
pub fn vault_move(
    state: State<'_, VaultFolderState>,
    from: String,
    to: String,
) -> Result<(), String> {
    let mut roots: Vec<PathBuf> = state
        .picked
        .lock()
        .map_err(|error| error.to_string())?
        .iter()
        .cloned()
        .collect();
    if let Some(current) = state
        .current
        .lock()
        .map_err(|error| error.to_string())?
        .clone()
    {
        roots.push(current);
    }
    let from = inside(&roots, Path::new(&from))?;
    let to = inside(&roots, Path::new(&to))?;
    move_no_replace(&from, &to).map_err(|error| error.to_string())
}

/// Starts the app again; the scope then holds only the folder in use.
#[tauri::command]
pub fn app_restart<R: Runtime>(app: AppHandle<R>) {
    app.restart();
}
