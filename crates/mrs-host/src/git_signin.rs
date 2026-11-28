//! Sign-ins for tables kept in a git repository (#780): an access token per server
//! (`github.com`, `git.chalmers.se`), pasted once in Home and kept in this computer's keychain
//! like the Sources manager's keys. The app hands it to git for that server only; it is never
//! written into a table, its repository address or a log.
//!
//! Which servers have one is listed (names only) in `git-signins.json` in the app's settings
//! folder, so asking whether a repository has a sign-in never touches the keychain, which on
//! macOS can stop to ask the person (see `Sources::list`).

use std::collections::BTreeSet;
use std::path::PathBuf;

use crate::sources::{app_config_dir, KEYCHAIN_SERVICE};

fn listed_file() -> Option<PathBuf> {
    app_config_dir().map(|d| d.join("git-signins.json"))
}

fn listed() -> BTreeSet<String> {
    listed_file().and_then(|f| std::fs::read_to_string(f).ok()).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn write_listed(hosts: &BTreeSet<String>) -> Result<(), String> {
    let file = listed_file().ok_or("This computer has no settings folder for MR Studio.")?;
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(file, serde_json::to_string_pretty(hosts).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

fn entry(host: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYCHAIN_SERVICE, &format!("git:{}", host.to_ascii_lowercase())).map_err(|e| e.to_string())
}

/// Whether this computer has a sign-in for the server. Never reads the keychain.
pub fn has(host: &str) -> bool {
    listed().contains(&host.to_ascii_lowercase())
}

/// The token for the server, when there is one.
pub fn token(host: &str) -> Option<String> {
    if !has(host) {
        return None;
    }
    entry(host).ok()?.get_password().ok().filter(|t| !t.trim().is_empty())
}

/// Keeps a token for the server, replacing the one there was.
pub fn save(host: &str, token: &str) -> Result<(), String> {
    let token = token.trim();
    if token.is_empty() {
        return Err("Paste the access token first.".into());
    }
    if token.chars().any(char::is_whitespace) {
        return Err("That does not look like an access token: it has spaces in it. Copy it again from the website.".into());
    }
    let entry = entry(host)?;
    // Linux's kernel keyring can refuse the very first write of a session; once more is enough.
    match entry.set_password(token) {
        Err(keyring::Error::NoEntry) => entry.set_password(token).map_err(|e| e.to_string())?,
        done => done.map_err(|e| e.to_string())?,
    }
    let mut hosts = listed();
    hosts.insert(host.to_ascii_lowercase());
    write_listed(&hosts)
}

/// Forgets the server's token.
pub fn forget(host: &str) -> Result<(), String> {
    match entry(host)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => {}
        Err(e) => return Err(e.to_string()),
    }
    let mut hosts = listed();
    hosts.remove(&host.to_ascii_lowercase());
    write_listed(&hosts)
}
