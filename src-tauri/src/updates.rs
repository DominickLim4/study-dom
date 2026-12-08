//! New versions of the installed app, from the published releases on GitHub. The page asks for
//! them (the updater plugin's `check` and `download_and_install`); the plugin reads the address
//! and the public key from tauri.conf.json, refuses an installer whose signature does not match
//! that key and the version it was signed for, and runs the installer, which closes the app and
//! opens it again in the new version.

use tauri::plugin::TauriPlugin;
use tauri::Runtime;

pub fn plugin<R: Runtime>() -> TauriPlugin<R, tauri_plugin_updater::Config> {
    tauri_plugin_updater::Builder::new().build()
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    const CONFIG: &str = include_str!("../tauri.conf.json");
    const CAPABILITY: &str = include_str!("../capabilities/main.json");
    /// "untrusted comment: minisign public key:", base64: what a public key file starts with.
    const PUBLIC_KEY_START: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6";

    fn parsed(text: &str) -> Value {
        serde_json::from_str(text).expect("valid JSON")
    }

    #[test]
    fn updates_come_only_from_the_published_releases_signed_with_the_app_key() {
        let config = parsed(CONFIG);
        let updater = &config["plugins"]["updater"];
        assert_eq!(
            updater["endpoints"],
            json!([
                "https://github.com/DominickLim4/study-dom/releases/latest/download/latest.json"
            ])
        );
        // The public key, never the private one.
        let key = updater["pubkey"].as_str().expect("a public key");
        assert!(
            key.starts_with(PUBLIC_KEY_START),
            "not a minisign public key"
        );
        // The manifest is not signed: the signature has to name the version it announces, or an
        // old signed installer could come back under a new version number.
        assert_eq!(updater["requireSignedVersion"], json!(true));
        for unsafe_option in [
            "dangerousInsecureTransportProtocol",
            "dangerousAcceptInvalidCerts",
            "dangerousAcceptInvalidHostnames",
            "allowDowngrades",
        ] {
            assert!(
                updater.get(unsafe_option).is_none(),
                "{unsafe_option} is set"
            );
        }
        // The installer shows its progress and opens the app again; installed for this person
        // only, it never asks for administrator rights.
        assert_eq!(updater["windows"], json!({ "installMode": "passive" }));
        assert_eq!(
            config["bundle"]["windows"]["nsis"]["installMode"],
            json!("currentUser")
        );
    }

    #[test]
    fn the_vault_folder_scope_holds_its_hidden_entries_and_nothing_dropped_on_the_window() {
        let fs = &parsed(CONFIG)["plugins"]["fs"];
        // The vault's own folder (.studydom) and the temporary files of writes start with a dot:
        // on macOS the scope leaves such names out unless told otherwise (Windows never did).
        assert_eq!(fs["requireLiteralLeadingDot"], json!(false));
        // A file dropped on the window never widens the scope (the drop handler is off anyway).
        assert_eq!(fs["scopeDroppedPaths"], json!(false));
    }

    #[test]
    fn the_build_never_needs_the_signing_key() {
        // The installer is signed after the build, by a job that never runs the build's code.
        assert_eq!(
            parsed(CONFIG)["bundle"]["createUpdaterArtifacts"],
            json!(false)
        );
    }

    #[test]
    fn the_main_window_may_only_look_for_and_install_updates() {
        let capability = parsed(CAPABILITY);
        assert_eq!(capability["windows"], json!(["main"]));
        let updater: Vec<&str> = capability["permissions"]
            .as_array()
            .expect("a list of permissions")
            .iter()
            .filter_map(Value::as_str)
            .filter(|permission| permission.starts_with("updater:"))
            .collect();
        assert_eq!(
            updater,
            ["updater:allow-check", "updater:allow-download-and-install"]
        );
        assert!(capability.get("remote").is_none(), "no web page may ask");
    }
}
