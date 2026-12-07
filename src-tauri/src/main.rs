// No console window behind the app in release builds on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod folder_checks;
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

/// Links to the web open in the person's browser; nothing else leaves the app.
fn open_outside(url: &Url) {
    if matches!(url.scheme(), "http" | "https") {
        let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
    }
}

fn main() {
    tauri::Builder::default()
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
        .invoke_handler(tauri::generate_handler![
            vault_folder::vault_folder_current,
            vault_folder::vault_folder_pick,
            vault_folder::vault_folder_use,
            vault_folder::vault_folder_reopen,
            vault_folder::vault_move,
            vault_folder::app_restart,
        ])
        .setup(|app| {
            vault_folder::restore(app.handle());
            // The main web view only ever shows the app itself: a page from the web would get
            // the app's access to the vault folder.
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("study-dom")
                .inner_size(1280.0, 820.0)
                .min_inner_size(900.0, 600.0)
                // The page's own drag and drop (the file tree, images dropped into a note): with
                // the system's handler on, WebView2 never gives the page those events.
                .disable_drag_drop_handler()
                .on_navigation(|url| {
                    if is_app_page(url) {
                        return true;
                    }
                    open_outside(url);
                    false
                })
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
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running study-dom");
}
