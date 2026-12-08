// No console window behind the app in release builds on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod folder_checks;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(feature = "probe")]
mod probe;
mod shell;
mod updates;
mod vault_folder;
mod vault_move;

use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
use url::Url;

/// The app's own pages: the bundled files, or the development server while developing.
fn is_app_page(url: &Url) -> bool {
    match (url.scheme(), url.host_str()) {
        ("tauri", _) => true,
        ("http" | "https", Some("tauri.localhost")) => true,
        ("http", Some("localhost")) => cfg!(debug_assertions) && url.port() == Some(1420),
        _ => false,
    }
}

/// A file the app itself made (a backup copy): a blob: URL of one of the app's own pages.
fn is_app_file(url: &Url) -> bool {
    url.scheme() == "blob" && Url::parse(url.path()).is_ok_and(|inner| is_app_page(&inner))
}

/// The music players' own pages. The window's content policy lets them load in frames only.
const PLAYER_HOSTS: [&str; 2] = ["open.spotify.com", "www.youtube-nocookie.com"];

/// What may load, asked for every navigation of the window and, on a Mac, of every frame in it:
/// WebKit asks about frames too, where WebView2 asks about the window only. A frame may show a
/// player (any other origin is already kept out of frames by the content policy); a frame's
/// navigation never opens the browser. The window itself only ever shows the app: its links to the
/// web all open a new window, which the browser takes (on_new_window).
fn may_load(url: &Url, frames_too: bool) -> bool {
    if is_app_page(url) {
        return true;
    }
    if frames_too {
        return url.scheme() == "https"
            && url
                .host_str()
                .is_some_and(|host| PLAYER_HOSTS.contains(&host));
    }
    open_outside(url);
    false
}

/// Links to the web open in the person's browser; nothing else leaves the app.
fn open_outside(url: &Url) {
    if matches!(url.scheme(), "http" | "https") {
        let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
    }
}

/// Closing the window quits the app (it has one window), after the page saved what it holds; and
/// the page hears when the window enters or leaves full screen.
#[cfg(target_os = "macos")]
fn watch_window(app: &tauri::AppHandle, window: &tauri::WebviewWindow) {
    use std::sync::atomic::{AtomicBool, Ordering};
    let app = app.clone();
    let watched = window.clone();
    let full_screen = AtomicBool::new(false);
    window.on_window_event(move |event| match event {
        tauri::WindowEvent::CloseRequested { api, .. } => {
            if !shell::request_quit(&app, false) {
                api.prevent_close();
            }
        }
        tauri::WindowEvent::Resized(_) => {
            let Ok(now) = watched.is_fullscreen() else {
                return;
            };
            if full_screen.swap(now, Ordering::SeqCst) != now {
                app.state::<shell::ShellState>()
                    .send(shell::ShellEvent::FullScreen { value: now });
            }
        }
        _ => {}
    });
}

fn main() {
    let builder = tauri::Builder::default();
    // The menu bar of a Mac, in Portuguese, with the app's own commands.
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(macos::menu)
        .on_menu_event(|app, event| macos::on_menu(app, event.id().as_ref()));
    builder
        // One copy of the app at a time: two would watch and write the same vault folder. Opening
        // it again brings the window already open to the front.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(updates::plugin())
        .manage(vault_folder::VaultFolderState::default())
        .manage(shell::ShellState::default())
        .invoke_handler(tauri::generate_handler![
            vault_folder::vault_folder_current,
            vault_folder::vault_folder_pick,
            vault_folder::vault_folder_use,
            vault_folder::vault_folder_reopen,
            vault_folder::vault_move,
            vault_folder::app_restart,
            shell::shell_listen,
            shell::shell_quit_answer,
            shell::app_location,
            shell::window_title_double_click,
            shell::window_background,
            #[cfg(feature = "probe")]
            probe::probe_report,
            #[cfg(feature = "probe")]
            probe::probe_outside,
            #[cfg(feature = "probe")]
            probe::probe_terminate,
            #[cfg(feature = "probe")]
            probe::probe_close_window,
            #[cfg(feature = "probe")]
            probe::probe_click,
        ])
        .setup(|app| {
            vault_folder::restore(app.handle());
            #[cfg(target_os = "macos")]
            macos::ask_before_quitting(app.handle());
            #[cfg(feature = "probe")]
            probe::update_without_page(app.handle());
            // The main web view only ever shows the app itself: a page from the web would get
            // the app's access to the vault folder.
            let window =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("study-dom")
                    .inner_size(1280.0, 820.0)
                    .min_inner_size(900.0, 600.0)
                    // The page's own drag and drop (the file tree, images dropped into a note): with
                    // the system's handler on, WebView2 never gives the page those events.
                    .disable_drag_drop_handler()
                    .on_navigation(|url| may_load(url, cfg!(target_os = "macos")))
                    // A link that asks for a new window (target=_blank): the browser, never a window
                    // of the app.
                    .on_new_window(|url, _features| {
                        open_outside(&url);
                        NewWindowResponse::Deny
                    })
                    // Only files the app made are saved, where the system saves downloads.
                    .on_download(|_webview, event| match event {
                        DownloadEvent::Requested { url, .. } => is_app_file(&url),
                        _ => true,
                    });
            #[cfg(feature = "probe")]
            let window = window.initialization_script(probe::INIT_SCRIPT);
            #[cfg(any(target_os = "macos", feature = "probe"))]
            let window = window.on_page_load(|webview, payload| {
                // The window starting to show a page that is not the app (only a frame may show a
                // player): the app's page is still there, and stops that load.
                #[cfg(target_os = "macos")]
                if payload.event() == tauri::webview::PageLoadEvent::Started
                    && !is_app_page(payload.url())
                {
                    let _ = webview.eval("window.stop()");
                }
                #[cfg(feature = "probe")]
                probe::on_page_load(webview.as_ref(), payload.url(), payload.event());
            });
            // On a Mac the page's top bar is the title bar: the system's buttons sit over it, and
            // the window shows the theme's color until the page paints.
            #[cfg(target_os = "macos")]
            let window = window
                .title_bar_style(tauri::TitleBarStyle::Overlay)
                .hidden_title(true)
                .traffic_light_position(tauri::LogicalPosition::new(
                    macos::WINDOW_BUTTONS_AT.0,
                    macos::WINDOW_BUTTONS_AT.1,
                ))
                .background_color(macos::saved_background(app.handle()));
            let window = window.build()?;
            #[cfg(target_os = "macos")]
            watch_window(app.handle(), &window);
            #[cfg(not(target_os = "macos"))]
            let _ = window;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running study-dom");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(text: &str) -> Url {
        Url::parse(text).unwrap()
    }

    #[test]
    fn loads_the_app_everywhere() {
        for frames_too in [false, true] {
            assert!(may_load(&url("tauri://localhost/index.html"), frames_too));
            assert!(may_load(
                &url("http://tauri.localhost/runner-frame.html"),
                frames_too
            ));
        }
    }

    #[test]
    fn lets_the_players_load_in_frames_where_frames_are_asked_about() {
        let spotify = url("https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC");
        let youtube = url("https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?enablejsapi=1");
        assert!(may_load(&spotify, true));
        assert!(may_load(&youtube, true));
        // Not over plain http, not another host, not a page that only looks like one.
        assert!(!may_load(
            &url("http://open.spotify.com/embed/track/x"),
            true
        ));
        assert!(!may_load(
            &url("https://open.spotify.com.example.com/embed"),
            true
        ));
        assert!(!may_load(&url("https://www.youtube.com/embed/x"), true));
        assert!(!may_load(&url("https://accounts.google.com/"), true));
        assert!(!may_load(&url("about:blank"), true));
    }
}
