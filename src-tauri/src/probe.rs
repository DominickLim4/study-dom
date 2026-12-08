//! A check of the built app driven from a script: Cargo feature `probe`, never in a release (see
//! scripts/macos-probe.sh). With it the app runs the JavaScript file named by STUDY_DOM_PROBE in its
//! window once the page loaded, appends what that script reports to the file named by
//! STUDY_DOM_PROBE_OUT, lets the script change files the way another program would, and takes the
//! folder named by STUDY_DOM_PROBE_PICK in place of the folder dialog's answer.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use tauri::webview::PageLoadEvent;
use tauri::{Runtime, Webview};

/// Collects the page's content policy violations from before its first script runs.
pub const INIT_SCRIPT: &str = r"
window.__probeViolations = [];
window.__probeErrors = [];
document.addEventListener('securitypolicyviolation', (event) => {
  window.__probeViolations.push(`${event.effectiveDirective} ${event.blockedURI} ${event.sourceFile}:${event.lineNumber}`);
});
window.__probeFunctionStacks = [];
window.Function = new Proxy(window.Function, {
  apply(target, self, args) {
    window.__probeFunctionStacks.push(new Error().stack);
    return Reflect.apply(target, self, args);
  },
});
window.addEventListener('error', (event) => {
  window.__probeErrors.push(`${event.message} ${event.filename}:${event.lineno}`);
});
window.addEventListener('unhandledrejection', (event) => {
  window.__probeErrors.push(`rejection: ${event.reason?.stack ?? event.reason}`);
});
";

/// The folder the dialog stands in for, when the probe set one.
pub fn picked_folder() -> Option<PathBuf> {
    std::env::var_os("STUDY_DOM_PROBE_PICK").map(PathBuf::from)
}

pub fn on_page_load<R: Runtime>(webview: &Webview<R>, url: &url::Url, event: PageLoadEvent) {
    if event != PageLoadEvent::Finished || url.path() != "/" && url.path() != "/index.html" {
        return;
    }
    let Some(script) =
        std::env::var_os("STUDY_DOM_PROBE").and_then(|file| fs::read_to_string(file).ok())
    else {
        return;
    };
    // A window behind others is one WebKit slows down (its timers wait): the checks run in front,
    // and stay there while the person keeps using the computer.
    if std::env::var_os("STUDY_DOM_PROBE_BACKGROUND").is_none() {
        let window = webview.window();
        let _ = window.set_always_on_top(true);
        let _ = window.set_focus();
    }
    let _ = webview.eval(script);
}

#[tauri::command]
pub fn probe_report(line: String) {
    let Some(out) = std::env::var_os("STUDY_DOM_PROBE_OUT") else {
        return;
    };
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(out) {
        let _ = writeln!(file, "{line}");
    }
}

/// With STUDY_DOM_PROBE_UPDATE set: looks for a new version, installs it and starts the app again,
/// right after the app starts and without the page (the same plugin calls the page makes), and
/// reports each step. For a computer whose screen is locked, where WebKit holds the page.
pub fn update_without_page<R: Runtime>(app: &tauri::AppHandle<R>) {
    use tauri_plugin_updater::UpdaterExt;
    if std::env::var_os("STUDY_DOM_PROBE_UPDATE").is_none() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let outcome: Result<bool, String> = async {
            let updater = app.updater().map_err(|error| error.to_string())?;
            let Some(update) = updater.check().await.map_err(|error| error.to_string())? else {
                probe_report("INFO no new version".into());
                return Ok(false);
            };
            probe_report(format!("INFO found {}", update.version));
            update
                .download_and_install(|_, _| {}, || {})
                .await
                .map_err(|error| error.to_string())?;
            probe_report("INFO installed".into());
            Ok(true)
        }
        .await;
        match outcome {
            Ok(installed) => {
                probe_report("DONE".into());
                if installed {
                    app.restart();
                }
            }
            Err(error) => {
                probe_report(format!("INFO refused: {error}"));
                probe_report("DONE".into());
            }
        }
    });
}

/// Another program's change in the vault folder, made outside the app's file system scope.
#[tauri::command]
pub fn probe_outside(
    op: String,
    path: String,
    to: Option<String>,
    text: Option<String>,
) -> Result<Vec<String>, String> {
    let path = Path::new(&path);
    let error = |error: std::io::Error| error.to_string();
    match op.as_str() {
        "write" => fs::write(path, text.unwrap_or_default()).map_err(error)?,
        "mkdir" => fs::create_dir_all(path).map_err(error)?,
        "rename" => fs::rename(path, to.ok_or("no destination")?).map_err(error)?,
        "remove" => fs::remove_dir_all(path)
            .or_else(|_| fs::remove_file(path))
            .map_err(error)?,
        // A folder nothing can be written into (0o555), or writable again (0o755).
        "lock" | "unlock" => {
            use std::os::unix::fs::PermissionsExt;
            let mode = if op == "lock" { 0o555 } else { 0o755 };
            fs::set_permissions(path, fs::Permissions::from_mode(mode)).map_err(error)?
        }
        // The names as stored, each with its length in code points: tells NFC from NFD.
        "list" => {
            let mut names: Vec<String> = fs::read_dir(path)
                .map_err(error)?
                .filter_map(|entry| entry.ok())
                .map(|entry| {
                    let name = entry.file_name().to_string_lossy().into_owned();
                    format!("{name}:{}", name.chars().count())
                })
                .collect();
            names.sort();
            return Ok(names);
        }
        _ => return Err(format!("unknown op {op}")),
    }
    Ok(Vec::new())
}

/// Closes the window, as its close button does.
#[tauri::command]
pub fn probe_close_window<R: Runtime>(window: tauri::WebviewWindow<R>) {
    let _ = window.close();
}

/// A click (or a double click) of the mouse at `x`, `y` (points from the window's top left), given
/// to the window the way the system gives it a real one: the window decides who gets it (its title
/// bar, or the page under it).
#[tauri::command]
pub fn probe_click<R: Runtime>(window: tauri::WebviewWindow<R>, x: f64, y: f64, clicks: isize) {
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::{NSEvent, NSEventModifierFlags, NSEventType, NSWindow};
        use objc2_foundation::NSPoint;
        let Ok(pointer) = window.ns_window() else {
            return;
        };
        // SAFETY: the window's own NSWindow, used on the main thread (a command without async).
        let ns_window: &NSWindow = unsafe { &*(pointer as *const NSWindow) };
        let point = NSPoint::new(x, ns_window.frame().size.height - y);
        for count in 1..=clicks {
            for kind in [NSEventType::LeftMouseDown, NSEventType::LeftMouseUp] {
                let event = NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
                    kind,
                    point,
                    NSEventModifierFlags(0),
                    0.0,
                    ns_window.windowNumber(),
                    None,
                    0,
                    count,
                    1.0,
                );
                if let Some(event) = event {
                    ns_window.sendEvent(&event);
                }
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (window, x, y, clicks);
}

/// Asks the system to quit the app, as ⌘Q, the Dock or a shutdown do.
#[tauri::command]
pub fn probe_terminate<R: Runtime>(app: tauri::AppHandle<R>) {
    #[cfg(target_os = "macos")]
    let _ = app.run_on_main_thread(|| {
        if let Some(mtm) = objc2_foundation::MainThreadMarker::new() {
            objc2_app_kit::NSApplication::sharedApplication(mtm).terminate(None);
        }
    });
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}
