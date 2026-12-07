//! The vault folder of this computer: which folder it is, picking another one, and the file
//! system scope. The web view may touch files only inside the folder in use, and only inside a
//! folder the person picked in the system's own dialog in this run of the app: a path the page
//! sends is never trusted by itself.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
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
    /// "empty", "vault" (has .studydom/vault.json) or "other" (refused).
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

/// What the folder holds. A folder that is not a plain folder (a link, a file) is an error.
fn contents(path: &Path) -> Result<&'static str, String> {
    let meta = fs::symlink_metadata(path).map_err(|error| error.to_string())?;
    if !meta.is_dir() {
        return Err("not a folder".into());
    }
    let mut entries = fs::read_dir(path).map_err(|error| error.to_string())?;
    if entries.next().is_none() {
        return Ok("empty");
    }
    let vault_info = path.join(".studydom").join("vault.json");
    let is_vault = fs::symlink_metadata(vault_info)
        .map(|meta| meta.is_file())
        .unwrap_or(false);
    Ok(if is_vault { "vault" } else { "other" })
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
    // Never a whole drive, as when picking: the scope would cover everything on it.
    let usable = pointer.v == 1 && pointer.path.is_absolute() && pointer.path.parent().is_some();
    usable.then_some(pointer.path)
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

fn allow<R: Runtime>(app: &AppHandle<R>, path: &Path) -> Result<(), String> {
    app.fs_scope()
        .allow_directory(path, true)
        .map_err(|error| error.to_string())
}

/// At start: the folder in the pointer becomes the only one in the scope.
pub fn restore<R: Runtime>(app: &AppHandle<R>) {
    let Some(path) = read_pointer(app) else {
        return;
    };
    // A folder that is missing now (moved, the Drive not running) is still the one in use; the
    // page says so and offers to pick another.
    if allow(app, &path).is_ok() {
        if let Ok(mut current) = app.state::<VaultFolderState>().current.lock() {
            *current = Some(path);
        }
    }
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
    let picked = app
        .dialog()
        .file()
        .set_title("Escolher pasta do cofre")
        .set_parent(&window)
        .blocking_pick_folder();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|error| error.to_string())?;
    // A whole drive is not a folder for a vault: the scope would cover everything on it.
    if !path.is_absolute() || path.parent().is_none() {
        return Ok(Some(PickedFolder {
            name: folder_name(&path),
            path: path.to_string_lossy().into_owned(),
            contents: "other",
        }));
    }
    let contents = contents(&path)?;
    if contents != "other" {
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
    if contents(&path)? != "vault" {
        return Err("this folder does not hold a vault".into());
    }
    write_pointer(&app, &path)?;
    let restart = current.as_deref().is_some_and(|previous| previous != path);
    *current = Some(path);
    Ok(restart)
}

/// Starts the app again; the scope then holds only the folder in use.
#[tauri::command]
pub fn app_restart<R: Runtime>(app: AppHandle<R>) {
    app.restart();
}
