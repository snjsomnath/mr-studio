//! MR Studio's own About window (#699), in place of the plain box the system draws: the logo,
//! version and build, this computer's system, credits, where the data comes from and the
//! open-source licences. A table's own credits stay on its controller (`tv.about`).

use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// The window's label; capabilities/about.json lets only it call the About commands.
pub const ABOUT: &str = "about";

/// The menu item id: the app menu on macOS, Help on Windows and Linux.
pub const MENU_ID: &str = "about";

#[derive(Debug, Serialize)]
pub struct AboutInfo {
    version: String,
    commit: Option<String>,
    built: Option<String>,
    /// "macOS", "Windows" or "Linux", and the processor: "macOS · Apple silicon".
    system: String,
}

#[tauri::command]
pub(crate) fn about_info(app: AppHandle) -> AboutInfo {
    let (commit, built) = crate::updates::build_stamp();
    AboutInfo {
        version: app.package_info().version.to_string(),
        commit: commit.map(String::from),
        built: built.map(String::from),
        system: system(),
    }
}

fn system() -> String {
    let os = match std::env::consts::OS {
        "macos" => "macOS",
        "windows" => "Windows",
        "linux" => "Linux",
        other => other,
    };
    let chip = match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => "Apple silicon",
        ("macos", "x86_64") => "Intel",
        (_, "x86_64") => "64-bit",
        (_, "aarch64") => "ARM",
        (_, other) => other,
    };
    format!("{os} · {chip}")
}

/// Opens the About window, or brings it forward, above the window that asked.
/// Async: on Windows a window built from a synchronous command or menu handler comes up
/// empty or hangs (tauri#4121), so the menu opens it through a task too (#810).
#[tauri::command]
pub(crate) async fn open_about(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    show(&app, Some(&window)).map_err(|e| e.to_string())
}

/// The Help menu's About: opened on a task, above the editor's window that has the menu.
pub(crate) fn open_from_menu(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let owner = app.get_webview_window(crate::EDITOR);
        crate::report(show(&app, owner.as_ref()).map_err(anyhow::Error::from));
    });
}

pub(crate) fn show(app: &AppHandle, owner: Option<&WebviewWindow>) -> tauri::Result<()> {
    let window = match app.get_webview_window(ABOUT) {
        Some(window) => window,
        None => {
            let mut builder = WebviewWindowBuilder::new(app, ABOUT, WebviewUrl::App("about.html".into()))
                .title("About MR Studio")
                .inner_size(520.0, 640.0)
                .min_inner_size(440.0, 480.0)
                .resizable(true)
                .center();
            // Owned by the window that asked, Windows keeps it above that window (#810).
            // The About window is never its own owner, and a full-screen surface is not asked.
            if let Some(owner) = owner.filter(|w| w.label() != ABOUT) {
                builder = builder.parent(owner)?;
            }
            builder.build()?
        }
    };
    window.unminimize()?;
    window.show()?;
    window.set_focus()
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_system_is_named_in_words() {
        let words = super::system();
        assert!(words.contains(" · "), "{words}");
        assert!(!words.contains("x86_64") && !words.contains("aarch64"), "{words}");
    }
}
