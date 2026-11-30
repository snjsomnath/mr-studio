//! Home's commands for tables kept in a git repository (#570). See `git_tables`.

use super::*;

/// Get a table from a repository…: clones it into the sites folder; Home lists it from there.
/// `token` is an access token pasted for a private repository (#780), kept for its server once
/// the table is here.
#[tauri::command]
pub(crate) async fn table_from_git(
    window: tauri::WebviewWindow,
    shell: State<'_, Shell>,
    remote: String,
    token: Option<String>,
) -> Result<SiteEntry, String> {
    let remote = remote.trim().to_string();
    if remote.is_empty() {
        return Err("Paste the repository's address, as its Clone button shows it.".into());
    }
    let into = shell.sites_folders.first().cloned().ok_or("There is no sites folder to keep the table in.")?;
    // How far it is goes to the window that asked, for its progress bar (#812).
    let path = tokio::task::spawn_blocking(move || {
        let progress = |p: git_tables::Progress| {
            let _ = tauri::Emitter::emit_to(&window, window.label(), "git-progress", p);
        };
        git_tables::clone(&remote, &into, token.as_deref(), &progress)
    })
    .await
    .map_err(text)??;
    let entry = sites::describe(sites::canonical(path), "sites folder");
    tracing::info!("got table '{}' from a repository into {}", entry.name, entry.path.display());
    Ok(entry)
}

/// What is new in the table's repository. None for a table that does not follow one.
#[tauri::command]
pub(crate) async fn table_git_state(path: PathBuf) -> Result<Option<git_tables::GitState>, String> {
    if !git_tables::follows(&path) {
        return Ok(None);
    }
    tokio::task::spawn_blocking(move || Some(git_tables::state(&path))).await.map_err(text)
}

/// Update: the repository's newest version, never while this table is on the screens. A table
/// open in the editor runs again on the new version.
#[tauri::command]
pub(crate) async fn table_git_update(app: AppHandle, shell: State<'_, Shell>, path: PathBuf) -> Result<u32, String> {
    let path = sites::canonical(path);
    let running = shell.running.lock().clone().filter(|r| r.site == path);
    if running.is_some() && is_presenting(&app) {
        return Err("This table is on the screens. Stop presenting, then update it.".into());
    }
    let table = path.clone();
    let taken = tokio::task::spawn_blocking(move || git_tables::update(&table)).await.map_err(text)??;
    if let (Some(running), true) = (running, taken > 0) {
        table::launch(&app, path.clone(), running.lan).await.map_err(text)?;
        app.state::<Shell>().operator.note(format!("'{}' is updated from its repository.", running.name));
    }
    Ok(taken)
}

/// Publish to the repository (#776): what changed here goes to the repository with the
/// author's note. Answers how many files went. Refused as `newer:N` when the repository has
/// something newer and as `nothing` when nothing changed; Home acts on those two.
#[tauri::command]
pub(crate) async fn table_git_publish(app: AppHandle, path: PathBuf, note: String) -> Result<usize, String> {
    let path = sites::canonical(path);
    let table = path.clone();
    let sent = tokio::task::spawn_blocking(move || git_tables::publish(&table, &note)).await.map_err(text)?.map_err(|e| e.words())?;
    tracing::info!("published {sent} changed file(s) of {} to its repository", path.display());
    app.state::<Shell>().operator.note(format!("Published {sent} changed file(s) to the repository."));
    Ok(sent)
}

/// Take the repository's version, when both the repository and this computer have changes.
/// Home makes a Duplicate first when the author keeps theirs too. Never while on the screens.
#[tauri::command]
pub(crate) async fn table_git_take_theirs(app: AppHandle, shell: State<'_, Shell>, path: PathBuf) -> Result<u32, String> {
    let path = sites::canonical(path);
    let running = shell.running.lock().clone().filter(|r| r.site == path);
    if running.is_some() && is_presenting(&app) {
        return Err("This table is on the screens. Stop presenting, then try again.".into());
    }
    let table = path.clone();
    let taken = tokio::task::spawn_blocking(move || git_tables::take_theirs(&table)).await.map_err(text)??;
    if let Some(running) = running {
        table::launch(&app, path.clone(), running.lan).await.map_err(text)?;
        app.state::<Shell>().operator.note(format!("'{}' is now the repository's version.", running.name));
    }
    Ok(taken)
}

/// Sign in… on a table's card (#780): keeps an access token for the repository's server in the
/// keychain, replacing the one there was. Home asks the repository again afterwards.
#[tauri::command]
pub(crate) async fn git_signin_save(host: String, token: String) -> Result<(), String> {
    let host = host.trim().to_ascii_lowercase();
    if host.is_empty() || host.contains(['/', ' ', '@']) {
        return Err("That is not a git server's name.".into());
    }
    tokio::task::spawn_blocking(move || mrs_host::git_signin::save(&host, &token)).await.map_err(text)?
}

/// Forget the sign-in: this computer no longer keeps a token for the server.
#[tauri::command]
pub(crate) async fn git_signin_forget(host: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || mrs_host::git_signin::forget(host.trim())).await.map_err(text)?
}
