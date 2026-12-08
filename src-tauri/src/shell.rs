//! What the window and the system around the page say to it, and what the page answers: the
//! commands of the menu bar, a request to quit, the window entering or leaving full screen. Used
//! on macOS (see macos.rs); on Windows the system draws its own title bar and menus are not set, so
//! nothing is sent and the commands below do nothing there.

// Most of this is reached from macos.rs only; on Windows it is compiled (and tested) all the same.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, State};

/// How long a request to quit waits for the page: a page that never answers (stuck, or gone)
/// cannot save anything more, and the person asked to quit.
const QUIT_ANSWER_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum ShellEvent {
    /// A command of the app chosen in the menu bar.
    Menu { command: &'static str },
    /// The person asked to quit (or the computer is shutting down): save, then answer.
    Quit,
    /// The window entered (true) or left full screen.
    FullScreen { value: bool },
}

/// Where a request to quit stands.
#[derive(Default, Debug, PartialEq, Eq)]
pub struct Quitting {
    /// The page was asked and has not answered yet; counts the requests, to tell a late timeout.
    pub asking: Option<u64>,
    pub asked: u64,
    /// The page answered that everything is saved: the app quits without asking again.
    pub allowed: bool,
    /// The system waits for an answer to its own request (macOS: NSTerminateLater).
    pub system_waits: bool,
}

/// What to do right now about a request to quit.
#[derive(Debug, PartialEq, Eq)]
pub enum QuitStep {
    /// Quit at once: the page already said so, or there is no page to ask.
    Now,
    /// Ask the page, request number `n`.
    Ask(u64),
    /// The page is being asked already; wait for its answer.
    Wait,
}

/// What follows the page's answer.
#[derive(Debug, PartialEq, Eq)]
pub enum QuitEnd {
    /// Quit: answer the system's own request with yes, or start quitting.
    Quit { system_waits: bool },
    /// Stay open: answer the system's own request with no.
    Stay { system_waits: bool },
    /// An answer nobody waits for any more (a timeout came first).
    Ignore,
}

impl Quitting {
    /// A request to quit; `from_system` when the system asks itself (⌘Q, the Dock, shutting down).
    pub fn request(&mut self, page_listens: bool, from_system: bool) -> QuitStep {
        if self.allowed || !page_listens {
            self.allowed = true;
            return QuitStep::Now;
        }
        self.system_waits |= from_system;
        if self.asking.is_some() {
            return QuitStep::Wait;
        }
        self.asked += 1;
        self.asking = Some(self.asked);
        QuitStep::Ask(self.asked)
    }

    /// The page's answer to request `n` (or the timeout's, standing in for it).
    pub fn answer(&mut self, n: u64, quit: bool) -> QuitEnd {
        if self.asking != Some(n) {
            return QuitEnd::Ignore;
        }
        self.asking = None;
        let system_waits = std::mem::take(&mut self.system_waits);
        if quit {
            self.allowed = true;
            QuitEnd::Quit { system_waits }
        } else {
            QuitEnd::Stay { system_waits }
        }
    }
}

#[derive(Default)]
pub struct ShellState {
    channel: Mutex<Option<Channel<ShellEvent>>>,
    pub quitting: Mutex<Quitting>,
}

impl ShellState {
    pub fn send(&self, event: ShellEvent) -> bool {
        match self.channel.lock() {
            Ok(channel) => channel
                .as_ref()
                .is_some_and(|channel| channel.send(event).is_ok()),
            Err(_) => false,
        }
    }

    pub fn page_listens(&self) -> bool {
        self.channel.lock().is_ok_and(|channel| channel.is_some())
    }
}

/// Asks the page whether it may quit, or quits at once. `from_system`: the system's own request,
/// which then waits for the answer. Returns whether the app may quit right now.
pub fn request_quit<R: Runtime>(app: &AppHandle<R>, from_system: bool) -> bool {
    let state = app.state::<ShellState>();
    let step = match state.quitting.lock() {
        Ok(mut quitting) => quitting.request(state.page_listens(), from_system),
        Err(_) => QuitStep::Now,
    };
    #[cfg(feature = "probe")]
    eprintln!("probe: request_quit from_system={from_system} step={step:?}");
    match step {
        QuitStep::Now => true,
        QuitStep::Wait => false,
        QuitStep::Ask(n) => {
            let sent = state.send(ShellEvent::Quit);
            #[cfg(feature = "probe")]
            eprintln!("probe: quit sent to the page: {sent}");
            if !sent {
                // The page is gone: nothing of it is left to save.
                if let Ok(mut quitting) = state.quitting.lock() {
                    let _ = quitting.answer(n, true);
                }
                return true;
            }
            let app = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(QUIT_ANSWER_TIMEOUT);
                finish_quit(&app, n, true);
            });
            false
        }
    }
}

fn finish_quit<R: Runtime>(app: &AppHandle<R>, n: u64, quit: bool) {
    let end = match app.state::<ShellState>().quitting.lock() {
        Ok(mut quitting) => quitting.answer(n, quit),
        Err(_) => return,
    };
    #[cfg(feature = "probe")]
    eprintln!("probe: answer {n} quit={quit} -> {end:?}");
    #[cfg(target_os = "macos")]
    crate::macos::end_quit(app, end);
    #[cfg(not(target_os = "macos"))]
    let _ = end;
}

/// The page's channel for what the shell tells it.
#[tauri::command]
pub fn shell_listen(state: State<'_, ShellState>, on_event: Channel<ShellEvent>) {
    if let Ok(mut channel) = state.channel.lock() {
        *channel = Some(on_event);
    }
}

/// The page's answer to a request to quit: true once everything is saved.
#[tauri::command]
pub fn shell_quit_answer<R: Runtime>(app: AppHandle<R>, state: State<'_, ShellState>, quit: bool) {
    let asking = state
        .quitting
        .lock()
        .ok()
        .and_then(|quitting| quitting.asking);
    if let Some(n) = asking {
        finish_quit(&app, n, quit);
    }
}

/// Where the app runs from: "installed", "disk-image" or "translocated" (see macos.rs).
#[tauri::command]
pub fn app_location() -> &'static str {
    #[cfg(target_os = "macos")]
    return crate::macos::location();
    #[cfg(not(target_os = "macos"))]
    "installed"
}

/// A double click on the page's title bar: what the system's settings say (macOS).
#[tauri::command]
pub fn window_title_double_click<R: Runtime>(window: tauri::WebviewWindow<R>) {
    #[cfg(target_os = "macos")]
    crate::macos::title_double_click(&window);
    #[cfg(not(target_os = "macos"))]
    let _ = window;
}

/// The color behind the page, shown before it paints: now, and at the next start (macOS).
#[tauri::command]
pub fn window_background<R: Runtime>(
    app: AppHandle<R>,
    window: tauri::WebviewWindow<R>,
    red: u8,
    green: u8,
    blue: u8,
) {
    #[cfg(target_os = "macos")]
    crate::macos::set_background(&app, &window, [red, green, blue]);
    #[cfg(not(target_os = "macos"))]
    let _ = (app, window, red, green, blue);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quits_at_once_when_no_page_listens_or_it_already_said_yes() {
        let mut quitting = Quitting::default();
        assert_eq!(quitting.request(false, true), QuitStep::Now);
        let mut quitting = Quitting {
            allowed: true,
            ..Quitting::default()
        };
        assert_eq!(quitting.request(true, true), QuitStep::Now);
    }

    #[test]
    fn asks_the_page_once_and_quits_on_its_yes() {
        let mut quitting = Quitting::default();
        assert_eq!(quitting.request(true, false), QuitStep::Ask(1));
        // ⌘Q pressed again while the page saves: the system now waits too.
        assert_eq!(quitting.request(true, true), QuitStep::Wait);
        assert_eq!(
            quitting.answer(1, true),
            QuitEnd::Quit { system_waits: true }
        );
        assert_eq!(quitting.request(true, true), QuitStep::Now);
    }

    #[test]
    fn stays_open_when_something_could_not_be_saved_and_asks_again_next_time() {
        let mut quitting = Quitting::default();
        assert_eq!(quitting.request(true, true), QuitStep::Ask(1));
        assert_eq!(
            quitting.answer(1, false),
            QuitEnd::Stay { system_waits: true }
        );
        assert!(!quitting.allowed);
        assert_eq!(quitting.request(true, false), QuitStep::Ask(2));
        assert_eq!(
            quitting.answer(2, false),
            QuitEnd::Stay {
                system_waits: false
            }
        );
    }

    #[test]
    fn ignores_an_answer_to_a_request_already_settled() {
        let mut quitting = Quitting::default();
        assert_eq!(quitting.request(true, false), QuitStep::Ask(1));
        assert_eq!(
            quitting.answer(1, false),
            QuitEnd::Stay {
                system_waits: false
            }
        );
        // The timeout of the first request comes after the page said no.
        assert_eq!(quitting.answer(1, true), QuitEnd::Ignore);
        assert!(!quitting.allowed);
    }
}
