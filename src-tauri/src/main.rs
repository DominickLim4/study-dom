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

/// The kinds of Spotify page the app embeds (SPOTIFY_KINDS in src/vault/music.ts).
const SPOTIFY_KINDS: [&str; 6] = ["playlist", "album", "track", "artist", "episode", "show"];

fn id_of(text: &str, lengths: std::ops::RangeInclusive<usize>, extra: &[char]) -> bool {
    lengths.contains(&text.len())
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || extra.contains(&c))
}

/// A music player, at exactly an address the app builds for one (embedUrl in
/// src/features/music/embed.ts): Spotify's `/embed/<kind>/<id>`, YouTube's `/embed/<id>` or
/// `/embed?list=…` on its privacy-enhanced host. Nothing else of those sites.
fn is_player(url: &Url) -> bool {
    if url.scheme() != "https"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return false;
    }
    let parts: Vec<&str> = url.path().split('/').skip(1).collect();
    match (url.host_str(), parts.as_slice()) {
        (Some("open.spotify.com"), ["embed", kind, id]) => {
            url.query().is_none() && SPOTIFY_KINDS.contains(kind) && id_of(id, 22..=22, &[])
        }
        (Some("www.youtube-nocookie.com"), ["embed"]) => true,
        (Some("www.youtube-nocookie.com"), ["embed", id]) => id_of(id, 11..=11, &['-', '_']),
        _ => false,
    }
}

/// What may load, asked for every navigation of the window and, on a Mac, of every frame in it:
/// WebKit asks about frames too, where WebView2 asks about the window only, and wry does not say
/// which of the two is asking. So on a Mac the players' addresses are allowed for the window too:
/// they are kept to the exact addresses of the players (above), and the page keeps a link dropped
/// on it from loading there (src/app/stray-drops.ts). A frame may show a player (any other origin
/// is already kept out of frames by the content policy). On a Mac no navigation opens the browser,
/// because a frame inside a player could ask for any address as often as it likes; the app's own
/// trips to the web go through a new window (on_new_window) or the shell's open_in_browser.
fn may_load(url: &Url, frames_too: bool) -> bool {
    if is_app_page(url) {
        return true;
    }
    if frames_too {
        return is_player(url);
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
            shell::shell_quit_saving,
            shell::shell_quit_answer,
            shell::open_in_browser,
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
            // No guard after the fact: by the time the window says it started loading another
            // page, the app's page is already being replaced (seen on macOS). What it may load
            // is decided before, in may_load, and the page keeps drops from loading (stray-drops).
            #[cfg(feature = "probe")]
            let window = window.on_page_load(|webview, payload| {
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

    #[test]
    fn lets_the_players_load_at_the_addresses_the_app_builds_for_them_only() {
        // What embedUrl (src/features/music/embed.ts) builds, for each kind.
        for kind in ["playlist", "album", "track", "artist", "episode", "show"] {
            let address = format!("https://open.spotify.com/embed/{kind}/37i9dQZF1DXcBWIGoYBM5M");
            assert!(may_load(&url(&address), true), "{address}");
        }
        assert!(may_load(
            &url("https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?enablejsapi=1&origin=tauri%3A%2F%2Flocalhost&playsinline=1"),
            true
        ));
        assert!(may_load(
            &url("https://www.youtube-nocookie.com/embed?listType=playlist&list=PLBCF2DAC6FFB574DE&enablejsapi=1&playsinline=1"),
            true
        ));
        // Nothing else of those sites: WebKit asks the same question for the window itself, and a
        // page of theirs there would replace the app's (a link or a file dropped on the window).
        for address in [
            "https://open.spotify.com/",
            "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC",
            "https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC/extra",
            "https://open.spotify.com/embed/track/short",
            "https://open.spotify.com/embed/user/4uLU6hMCjMI75M1A2tKUQC",
            "https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC?go=elsewhere",
            "https://open.spotify.com:8443/embed/track/4uLU6hMCjMI75M1A2tKUQC",
            "https://user@open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC",
            "https://www.youtube-nocookie.com/",
            "https://www.youtube-nocookie.com/watch?v=aqz-KE-bpKQ",
            "https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ/more",
            "https://www.youtube-nocookie.com/embed/too-long-for-an-id",
            "https://www.youtube-nocookie.com/embed/",
        ] {
            assert!(!may_load(&url(address), true), "{address}");
        }
    }
}
