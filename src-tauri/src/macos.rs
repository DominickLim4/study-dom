//! The app on a Mac: the window's title bar drawn by the page with the system's three buttons over
//! it, the menu bar in Portuguese, quitting only after the page saved what it holds (also when the
//! system quits the app to shut down or log out), where the app runs from, and the color behind
//! the page before it paints.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use objc2::ffi;
use objc2::runtime::{AnyObject, Imp, Sel};
use objc2::sel;
use objc2_app_kit::{NSApplication, NSWindow};
use objc2_foundation::{MainThreadMarker, NSString, NSUserDefaults};
use serde::{Deserialize, Serialize};
use tauri::menu::{
    AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu, HELP_SUBMENU_ID, WINDOW_SUBMENU_ID,
};
use tauri::window::Color;
use tauri::{AppHandle, Manager, Runtime, Wry};

use crate::shell::{request_quit, QuitEnd, ShellEvent, ShellState};

/// Where the three window buttons sit: 18 pt from the left edge, and vertically on the middle
/// line of the page's top bar (48 pt high). Measured on screen (macOS 27): the buttons' centre
/// lands 2 pt above this offset, so 26 puts it at 24.
pub const WINDOW_BUTTONS_AT: (f64, f64) = (18.0, 26.0);

/// The menu items that run a command of the app, by the name the page knows them by.
const APP_COMMANDS: [&str; 5] = [
    "settings",
    "new-note",
    "palette",
    "check-update",
    "shortcuts",
];

pub fn menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let item = |id: &str, text: &str, shortcut: Option<&str>| {
        MenuItem::with_id(app, id, text, true, shortcut)
    };
    let about = AboutMetadata {
        name: Some("study-dom".into()),
        version: Some(app.package_info().version.to_string()),
        copyright: Some("Todos os direitos reservados.".into()),
        ..AboutMetadata::default()
    };
    let app_menu = Submenu::with_items(
        app,
        "study-dom",
        true,
        &[
            &PredefinedMenuItem::about(app, Some("Sobre o study-dom"), Some(about))?,
            &item("check-update", "Procurar Atualização…", None)?,
            &PredefinedMenuItem::separator(app)?,
            &item("settings", "Configurações…", Some("CmdOrCtrl+,"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, Some("Serviços"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, Some("Ocultar study-dom"))?,
            &PredefinedMenuItem::hide_others(app, Some("Ocultar Outros"))?,
            &PredefinedMenuItem::show_all(app, Some("Mostrar Tudo"))?,
            &PredefinedMenuItem::separator(app)?,
            // The system's own quit: it asks the app (applicationShouldTerminate) as a shutdown does.
            &PredefinedMenuItem::quit(app, Some("Encerrar study-dom"))?,
        ],
    )?;
    let file = Submenu::with_items(
        app,
        "Arquivo",
        true,
        &[&item("new-note", "Nova Nota", Some("CmdOrCtrl+N"))?],
    )?;
    // Without these, copying and pasting by keyboard does nothing in the web view.
    let edit = Submenu::with_items(
        app,
        "Editar",
        true,
        &[
            &PredefinedMenuItem::undo(app, Some("Desfazer"))?,
            &PredefinedMenuItem::redo(app, Some("Refazer"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, Some("Recortar"))?,
            &PredefinedMenuItem::copy(app, Some("Copiar"))?,
            &PredefinedMenuItem::paste(app, Some("Colar"))?,
            &PredefinedMenuItem::select_all(app, Some("Selecionar Tudo"))?,
        ],
    )?;
    let view = Submenu::with_items(
        app,
        "Visualizar",
        true,
        &[
            &item("palette", "Paleta de Comandos", Some("CmdOrCtrl+K"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::fullscreen(app, Some("Entrar em Tela Cheia"))?,
        ],
    )?;
    let window = Submenu::with_id_and_items(
        app,
        WINDOW_SUBMENU_ID,
        "Janela",
        true,
        &[
            &PredefinedMenuItem::minimize(app, Some("Minimizar"))?,
            &PredefinedMenuItem::maximize(app, Some("Zoom"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::bring_all_to_front(app, Some("Trazer Tudo para a Frente"))?,
        ],
    )?;
    let help = Submenu::with_id_and_items(
        app,
        HELP_SUBMENU_ID,
        "Ajuda",
        true,
        &[&item("shortcuts", "Atalhos de Teclado", None)?],
    )?;
    Menu::with_items(app, &[&app_menu, &file, &edit, &view, &window, &help])
}

/// A menu item of the app's own: the page runs the command of that name.
pub fn on_menu<R: Runtime>(app: &AppHandle<R>, id: &str) {
    if let Some(command) = APP_COMMANDS.iter().find(|command| **command == id) {
        app.state::<ShellState>().send(ShellEvent::Menu { command });
    }
}

// ---- quitting --------------------------------------------------------------------------------

static APP: OnceLock<AppHandle<Wry>> = OnceLock::new();

/// NSTerminateNow and NSTerminateLater.
const TERMINATE_NOW: usize = 1;
const TERMINATE_LATER: usize = 2;

/// The system asks whether the app may quit: ⌘Q, Encerrar in the Dock, a shutdown or a log out.
/// Not yet, unless the page already said so: the page is asked, and its answer is the system's.
extern "C-unwind" fn should_terminate(
    _this: &AnyObject,
    _cmd: Sel,
    _sender: *mut AnyObject,
) -> usize {
    match APP.get() {
        Some(app) if !request_quit(app, true) => TERMINATE_LATER,
        _ => TERMINATE_NOW,
    }
}

/// Teaches the app's delegate (made by the window library, which does not answer this question)
/// to answer applicationShouldTerminate:, so quitting waits for the page.
pub fn ask_before_quitting(app: &AppHandle<Wry>) {
    let _ = APP.set(app.clone());
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let ns_app = NSApplication::sharedApplication(mtm);
    let Some(delegate) = ns_app.delegate() else {
        return;
    };
    let object: &AnyObject = delegate.as_ref();
    // SAFETY: the function matches the selector's types (an object, a selector, an object; an
    // NSUInteger back, "Q@:@"), and stays valid for the life of the process.
    unsafe {
        let class = ffi::object_getClass(object) as *mut _;
        let imp: Imp = std::mem::transmute::<
            extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject) -> usize,
            Imp,
        >(should_terminate);
        ffi::class_addMethod(
            class,
            sel!(applicationShouldTerminate:),
            imp,
            c"Q@:@".as_ptr(),
        );
    }
    // AppKit looks at what a delegate answers when it is set: set it again.
    ns_app.setDelegate(Some(&delegate));
}

/// After the page's answer: quit, or stay, answering the system when it asked itself.
pub fn end_quit<R: Runtime>(app: &AppHandle<R>, end: &QuitEnd) {
    match *end {
        QuitEnd::Ignore
        | QuitEnd::Wait
        | QuitEnd::Stay {
            system_waits: false,
        } => {}
        QuitEnd::Quit {
            system_waits: false,
        } => app.exit(0),
        QuitEnd::Quit { system_waits: true } | QuitEnd::Stay { system_waits: true } => {
            let quit = matches!(*end, QuitEnd::Quit { .. });
            let _ = app.run_on_main_thread(move || {
                if let Some(mtm) = MainThreadMarker::new() {
                    NSApplication::sharedApplication(mtm).replyToApplicationShouldTerminate(quit);
                }
            });
        }
    }
}

// ---- where the app runs from -----------------------------------------------------------------

/// "translocated": macOS runs a downloaded app that was not moved yet from a random read-only
/// folder (App Translocation). "disk-image": the app runs from a read-only volume, as the disk
/// image it came in. Either way an update cannot replace it there.
pub fn location() -> &'static str {
    let Some(bundle) = std::env::current_exe().ok().and_then(|exe| bundle_of(&exe)) else {
        return "installed";
    };
    location_of(&bundle, read_only_volume(&bundle))
}

fn location_of(bundle: &Path, read_only: bool) -> &'static str {
    if bundle
        .components()
        .any(|part| part.as_os_str() == "AppTranslocation")
    {
        "translocated"
    } else if read_only {
        "disk-image"
    } else {
        "installed"
    }
}

/// The .app folder the executable is in (…/study-dom.app/Contents/MacOS/study-dom).
fn bundle_of(exe: &Path) -> Option<PathBuf> {
    let bundle = exe.parent()?.parent()?.parent()?;
    (bundle.extension()? == "app").then(|| bundle.to_path_buf())
}

fn read_only_volume(path: &Path) -> bool {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    let Ok(c_path) = CString::new(path.as_os_str().as_bytes()) else {
        return false;
    };
    // SAFETY: statfs fills the struct it is given; the path is NUL-terminated.
    unsafe {
        let mut stats: libc::statfs = std::mem::zeroed();
        libc::statfs(c_path.as_ptr(), &mut stats) == 0
            && (stats.f_flags & libc::MNT_RDONLY as u32) != 0
    }
}

// ---- the window ------------------------------------------------------------------------------

/// A double click on the title bar does what Ajustes do for title bars: minimize, nothing, or
/// zoom (the default).
pub fn title_double_click<R: Runtime>(window: &tauri::WebviewWindow<R>) {
    let action = NSUserDefaults::standardUserDefaults()
        .stringForKey(&NSString::from_str("AppleActionOnDoubleClick"))
        .map(|action| action.to_string());
    let Ok(pointer) = window.ns_window() else {
        return;
    };
    // SAFETY: the pointer is the window's NSWindow, alive while `window` is; used on the main
    // thread, where commands without `async` run.
    let ns_window: &NSWindow = unsafe { &*(pointer as *const NSWindow) };
    match action.as_deref() {
        Some("Minimize") => ns_window.performMiniaturize(None),
        Some("None") => {}
        _ => ns_window.performZoom(None),
    }
}

const WINDOW_FILE: &str = "window.json";

#[derive(Serialize, Deserialize)]
struct WindowRecord {
    v: u32,
    background: [u8; 3],
}

fn window_file<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    Some(app.path().app_data_dir().ok()?.join(WINDOW_FILE))
}

/// The color the window had when the app last ran, for the first paint; the light theme's frame
/// before any.
pub fn saved_background<R: Runtime>(app: &AppHandle<R>) -> Color {
    let saved = window_file(app)
        .and_then(|file| fs::read_to_string(file).ok())
        .and_then(|text| serde_json::from_str::<WindowRecord>(&text).ok())
        .filter(|record| record.v == 1);
    let [red, green, blue] = saved.map_or([0xf6, 0xf6, 0xf4], |record| record.background);
    Color(red, green, blue, 255)
}

pub fn set_background<R: Runtime>(
    app: &AppHandle<R>,
    window: &tauri::WebviewWindow<R>,
    [red, green, blue]: [u8; 3],
) {
    let _ = window.set_background_color(Some(Color(red, green, blue, 255)));
    let Some(file) = window_file(app) else {
        return;
    };
    let Some(dir) = file.parent() else {
        return;
    };
    let record = WindowRecord {
        v: 1,
        background: [red, green, blue],
    };
    let Ok(text) = serde_json::to_string(&record) else {
        return;
    };
    // Written beside and moved over the old one, as the vault folder's pointer is.
    let temp = dir.join(format!("{WINDOW_FILE}.tmp"));
    if fs::create_dir_all(dir).is_ok() && fs::write(&temp, text).is_ok() {
        let _ = fs::rename(&temp, &file);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_where_the_app_runs_from() {
        let translocated =
            Path::new("/private/var/folders/xy/T/AppTranslocation/9F1E-4A/d/study-dom.app");
        assert_eq!(location_of(translocated, true), "translocated");
        assert_eq!(
            location_of(Path::new("/Volumes/study-dom/study-dom.app"), true),
            "disk-image"
        );
        assert_eq!(
            location_of(Path::new("/Applications/study-dom.app"), false),
            "installed"
        );
        assert_eq!(
            location_of(Path::new("/Users/ana/Applications/study-dom.app"), false),
            "installed"
        );
    }

    #[test]
    fn finds_the_app_folder_of_its_executable() {
        assert_eq!(
            bundle_of(Path::new(
                "/Applications/study-dom.app/Contents/MacOS/study-dom"
            )),
            Some(PathBuf::from("/Applications/study-dom.app"))
        );
        // Run from the build folder while developing: no app folder.
        assert_eq!(bundle_of(Path::new("/x/target/debug/study-dom")), None);
    }

    #[test]
    fn sees_a_read_only_volume() {
        assert!(read_only_volume(Path::new("/System")));
        assert!(!read_only_volume(Path::new(env!("CARGO_MANIFEST_DIR"))));
    }
}
