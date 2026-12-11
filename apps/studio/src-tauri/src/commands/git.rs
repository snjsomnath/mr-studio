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
    let path = sites::canonical(path);
    // Someone else's table: its programs are asked about before they run, and again when an update brings others (#999).
    shell.allow(|allowed| allowed.follows_repository(&path));
    let entry = sites::describe(path, "sites folder");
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

/// Update by itself (#1137): on this computer, the table takes the repository's newest version
/// when MR Studio starts and when a show starts. Kept with the table's own per-computer files.
#[tauri::command]
pub(crate) async fn table_git_set_by_itself(path: PathBuf, on: bool) -> Result<(), String> {
    let path = sites::canonical(path);
    tokio::task::spawn_blocking(move || git_tables::set_by_itself(&path, on)).await.map_err(text)?
}

/// Before a show starts (#1137): the open table takes the repository's newest version when
/// Update by itself is on, and runs again on it. A change made here, or a repository out of
/// reach, leaves the table as it is and the show starts anyway; the operator's notes say why.
pub(crate) async fn update_before_show(app: &AppHandle) {
    let shell = app.state::<Shell>();
    let Some(running) = shell.running.lock().clone() else { return };
    let table = running.site.clone();
    let done = match tokio::task::spawn_blocking(move || git_tables::update_by_itself(&table)).await {
        Ok(done) => done,
        Err(e) => return tracing::warn!("update by itself: {e}"),
    };
    match done {
        git_tables::ByItself::Off | git_tables::ByItself::Current => {}
        git_tables::ByItself::Took(n) => {
            tracing::info!("update by itself: took {n} new version(s) of {}", running.site.display());
            match table::launch(app, running.site.clone(), running.lan).await {
                Ok(()) => shell.operator.note(format!("'{}' updated itself from its repository before the show.", running.name)),
                Err(e) => tracing::warn!("update by itself: run again: {e:#}"),
            }
        }
        git_tables::ByItself::Kept(why) => {
            tracing::info!("update by itself: kept {}: {why}", running.site.display());
            shell.operator.note(format!("'{}' did not update itself: {why}", running.name));
        }
    }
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

/// Set-aside changes… on a git table's card (#932): what "Take the repository's" set aside here, newest first.
#[tauri::command]
pub(crate) async fn table_git_set_aside(path: PathBuf) -> Result<Vec<git_tables::SetAside>, String> {
    let path = sites::canonical(path);
    tokio::task::spawn_blocking(move || git_tables::set_aside(&path)).await.map_err(text)
}

/// Restore as a separate table (#932): a copy of the table as it is now, with the set-aside
/// changes laid over it, named for when they were set aside. The table itself is not touched.
#[tauri::command]
pub(crate) async fn table_git_restore_aside(shell: State<'_, Shell>, path: PathBuf, id: String) -> Result<PathBuf, String> {
    let path = sites::canonical(path);
    let folder = file_menu::default_folder(&path, &shell.sites_folders);
    let sites_folders = shell.sites_folders.clone();
    let from = path.clone();
    let made = tokio::task::spawn_blocking(move || -> Result<PathBuf, String> {
        let staging = std::env::temp_dir().join(format!("mrs-set-aside-{}-{}", std::process::id(), mrs_site::autosave::now()));
        let _ = std::fs::remove_dir_all(&staging);
        file_menu::copy_dir(&path, &staging).map_err(|e| format!("could not copy the table: {e}"))?;
        let laid = git_tables::lay_aside_over(&path, &id, &staging);
        let name = laid.as_ref().ok().and_then(|_| {
            let site: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(staging.join("site.json")).ok()?).ok()?;
            site["name"].as_str().map(str::to_string)
        });
        let result = laid.and_then(|_| {
            // "2026-12-02 18-45-03" reads as "2026-12-02 18.45".
            let when = id.get(..16).map_or_else(|| id.clone(), |w| format!("{}.{}", &w[..13], &w[14..]));
            let name = format!("{} (set aside {when})", name.unwrap_or_else(|| "Table".into()));
            let copy = file_menu::copy_name(&folder, &name);
            let copy = copy.strip_suffix(" copy").map(str::to_string).filter(|c| !folder.join(c).exists()).unwrap_or(copy);
            let target = folder.join(&copy);
            file_menu::copy_table(&staging, &target, &copy).map_err(text)?;
            Ok(target)
        });
        let _ = std::fs::remove_dir_all(&staging);
        result
    })
    .await
    .map_err(text)??;
    tracing::info!("restored set-aside changes as {}", made.display());
    shell.allow(|allowed| allowed.copied(&from, &sites::canonical(made.clone())));
    if !sites_folders.iter().any(|f| Some(f.as_path()) == made.parent()) {
        let mut settings = shell.settings();
        let target = sites::canonical(made.clone());
        if !settings.sites.contains(&target) {
            settings.sites.push(target);
            settings.write(&shell.settings_path()).map_err(text)?;
        }
    }
    Ok(sites::canonical(made))
}

/// Deletes one set of set-aside changes from this computer (#932).
#[tauri::command]
pub(crate) async fn table_git_forget_aside(path: PathBuf, id: String) -> Result<(), String> {
    let path = sites::canonical(path);
    tokio::task::spawn_blocking(move || git_tables::forget_aside(&path, &id)).await.map_err(text)?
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
