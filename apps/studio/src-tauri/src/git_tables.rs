//! Tables kept in a git repository (#570): Home gets one from a repository's address, picks up
//! new versions from it, and (#776) publishes a change made here back to it.
//!
//! Nothing here ever merges. Update is fast-forward only and refused when the table was changed
//! here; Publish is refused when the repository has something newer and never force-pushes.
//! When both happened, the author chooses: keep this computer's version as a separate table
//! (Duplicate) and take the repository's, or just take the repository's. One computer authors a
//! table; the others follow it. Nothing happens while the table is on the screens, and only
//! when someone presses a button. Signing in (#780) is an access token pasted once in Home and
//! kept in the keychain (`mrs_host::git_signin`), handed to git for that server only through a
//! credential helper that reads it from the environment, so it never lands in the table's
//! repository address, its .git/config or a log. Without one, git's own sign-in still works
//! (Git Credential Manager, an SSH key). What belongs to this computer (calibration,
//! .mrstudio, .cache) is never published and is left as it is.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use serde::{Deserialize, Serialize};

/// What Home shows for a table that follows a repository.
#[derive(Clone, Debug, Default, Serialize, PartialEq)]
pub struct GitState {
    /// Where it comes from, without any sign-in in it: `git.chalmers.se/group/table`.
    pub remote: String,
    /// New versions in the repository not yet here. None when the repository could not be reached.
    pub behind: Option<u32>,
    /// Files changed, added or removed on this computer that the repository does not have.
    pub changed_here: Vec<String>,
    /// Versions published here with git but not yet sent to the repository (a Publish that was
    /// cut off, or a commit made by hand). Publish sends them.
    pub ahead: u32,
    /// Why the repository could not be reached, in words.
    pub problem: Option<String>,
    /// The server a token signs in to (`git.chalmers.se`), for an https address. None for an
    /// SSH address, which signs in with its key.
    pub host: Option<String>,
    /// Whether this computer keeps a token for that server.
    pub signed_in: bool,
    /// Update by itself (#1137): this computer takes the newest version on start and on Present.
    pub by_itself: bool,
}

/// A sign-in for one git server (#780): the token pasted in Home, and the user name git sends
/// with it. GitHub and GitLab both take any user name with a token; these are the ones their
/// own guides use.
#[derive(Clone)]
pub struct Signin {
    user: String,
    token: String,
}

impl Signin {
    fn new(host: &str, token: &str) -> Self {
        let user = if host == "github.com" { "x-access-token" } else { "oauth2" };
        Self { user: user.into(), token: token.trim().into() }
    }
}

/// The server of an https address: `https://git.chalmers.se/group/table.git` → `git.chalmers.se`.
/// None for SSH (`git@github.com:...`) and anything else a token does not work with.
pub fn host_of(remote: &str) -> Option<String> {
    let rest = remote.trim().strip_prefix("https://")?;
    let authority = rest.split('/').next()?;
    let host = authority.rsplit_once('@').map_or(authority, |(_, host)| host).to_ascii_lowercase();
    (!host.is_empty()).then_some(host)
}

/// Gives git the token on stdin when it asks (`get`), and nothing for `store` or `erase`. The
/// token itself comes from the environment, never the command line, which others can see.
const HELPER: &str =
    r#"credential.helper=!f() { test "$1" = get && printf 'username=%s\npassword=%s\n' "$MRS_GIT_USER" "$MRS_GIT_TOKEN"; }; f"#;

/// What reaches the repository's server (or, for merge and reset, may fetch Git LFS files).
fn reaches_server(args: &[&str]) -> bool {
    matches!(args.first(), Some(&("clone" | "fetch" | "push" | "pull" | "ls-remote" | "lfs" | "merge" | "reset" | "checkout")))
}

/// The token kept for the repository this git command reaches, if there is one.
fn kept_signin(dir: Option<&Path>, args: &[&str]) -> Option<Signin> {
    if !reaches_server(args) {
        return None;
    }
    let remote = if args.first() == Some(&"clone") {
        args.iter().find(|a| a.contains("://"))?.to_string()
    } else {
        run(dir, &["config", "--get", "remote.origin.url"], Duration::from_secs(10), None).ok()?
    };
    let host = host_of(&remote)?;
    mrs_host::git_signin::token(&host).map(|token| Signin::new(&host, &token))
}

fn git(dir: Option<&Path>, args: &[&str], timeout: Duration) -> Result<String, String> {
    let signin = kept_signin(dir, args);
    run(dir, args, timeout, signin.as_ref())
}

fn run(dir: Option<&Path>, args: &[&str], timeout: Duration, signin: Option<&Signin>) -> Result<String, String> {
    let mut command = Command::new("git");
    if let Some(dir) = dir {
        command.current_dir(dir);
    }
    if let Some(signin) = signin {
        // Only this token for this command: the empty helper clears any others first.
        command.args(["-c", "credential.helper=", "-c", HELPER]).env("MRS_GIT_USER", &signin.user).env("MRS_GIT_TOKEN", &signin.token);
    }
    // Never stop to ask for a password in a terminal nobody sees.
    command.args(args).env("GIT_TERMINAL_PROMPT", "0").stdin(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // no console window
    }
    let child = command.stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped()).spawn().map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => "Git is not installed on this computer. Install it from git-scm.com, then try again.".to_string(),
        _ => format!("git could not start: {e}"),
    })?;
    let (send, receive) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = send.send(child.wait_with_output());
    });
    let output = receive
        .recv_timeout(timeout)
        .map_err(|_| "The repository did not answer in time. Check the address and the network.".to_string())?
        .map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).trim_end().to_string())
    } else {
        let said = String::from_utf8_lossy(&output.stderr);
        Err(plain(said.trim(), signin.is_some()))
    }
}

/// How far a long git command is (#812): a step in words, how far through it, and git's
/// own amounts ("12.3 MiB | 2.1 MiB/s").
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Progress {
    pub step: &'static str,
    pub percent: Option<u8>,
    pub detail: String,
}

/// How long a git command may say nothing before it is taken for stuck. A big table on a
/// slow network can take much longer than this in all; what matters is that it keeps moving.
const QUIET_FOR: Duration = Duration::from_secs(120);

/// One line of git's progress, in words: "Receiving objects:  45% (123/456), 12.3 MiB | 2.1 MiB/s".
fn progress_of(line: &str) -> Option<Progress> {
    let (what, rest) = line.trim().strip_prefix("remote: ").unwrap_or(line.trim()).split_once(':')?;
    let step = match what.trim() {
        "Enumerating objects" | "Counting objects" | "Compressing objects" => "Asking the repository",
        "Receiving objects" => "Downloading",
        "Resolving deltas" => "Unpacking",
        "Updating files" | "Checking out files" => "Writing the files",
        "Filtering content" | "Downloading LFS objects" => "Downloading the large files",
        _ => return None,
    };
    let rest = rest.trim();
    let percent = rest.split_once('%').and_then(|(n, _)| n.trim().parse::<u8>().ok()).map(|n| n.min(100));
    let detail = rest.split_once("), ").map(|(_, d)| d.trim_end_matches(", done.").trim().to_string()).unwrap_or_default();
    Some(Progress { step, percent, detail })
}

/// Runs a git command that may take minutes (getting a table), telling `progress` how far it
/// is. It is stopped only when git says nothing for [`QUIET_FOR`].
fn run_watched(dir: Option<&Path>, args: &[&str], signin: Option<&Signin>, progress: &dyn Fn(Progress)) -> Result<String, String> {
    use std::io::Read;
    let mut command = Command::new("git");
    if let Some(dir) = dir {
        command.current_dir(dir);
    }
    if let Some(signin) = signin {
        command.args(["-c", "credential.helper=", "-c", HELPER]).env("MRS_GIT_USER", &signin.user).env("MRS_GIT_TOKEN", &signin.token);
    }
    command.args(args).env("GIT_TERMINAL_PROMPT", "0").stdin(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // no console window
    }
    let mut child =
        command.stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped()).spawn().map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => {
                "Git is not installed on this computer. Install it from git-scm.com, then try again.".to_string()
            }
            _ => format!("git could not start: {e}"),
        })?;
    let mut stdout = child.stdout.take().expect("piped");
    let out = std::thread::spawn(move || {
        let mut text = String::new();
        let _ = stdout.read_to_string(&mut text);
        text
    });
    // Git rewrites its progress line with \r; each piece is a line here.
    let mut stderr = child.stderr.take().expect("piped");
    let (send, receive) = std::sync::mpsc::channel::<String>();
    std::thread::spawn(move || {
        let mut buffer = [0u8; 4096];
        let mut line = Vec::new();
        while let Ok(n) = stderr.read(&mut buffer) {
            if n == 0 {
                break;
            }
            for &b in &buffer[..n] {
                if b == b'\r' || b == b'\n' {
                    if !line.is_empty() && send.send(String::from_utf8_lossy(&line).into_owned()).is_err() {
                        return;
                    }
                    line.clear();
                } else {
                    line.push(b);
                }
            }
        }
        if !line.is_empty() {
            let _ = send.send(String::from_utf8_lossy(&line).into_owned());
        }
    });
    let mut said = Vec::new();
    loop {
        match receive.recv_timeout(QUIET_FOR) {
            Ok(line) => match progress_of(&line) {
                Some(p) => progress(p),
                None => said.push(line),
            },
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("The repository stopped answering for two minutes. Check the network, then try again.".into());
            }
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let stdout = out.join().unwrap_or_default();
    if status.success() {
        Ok(stdout.trim_end().to_string())
    } else {
        Err(plain(said.join("\n").trim(), signin.is_some()))
    }
}

/// Git's own words, made into advice where we know what they mean. `signed` says whether a
/// token from Home went with the command.
fn plain(said: &str, signed: bool) -> String {
    let lower = said.to_ascii_lowercase();
    if lower.contains("authentication")
        || lower.contains("could not read username")
        || lower.contains("permission denied")
        || lower.contains("access denied")
        || lower.contains("invalid username or")
    {
        if signed {
            "The repository did not accept this computer's access token. It may have expired or may not include this repository. Make a new one and press Sign in… on the table."
                .into()
        } else {
            "The repository is private and wants a sign-in. Paste an access token with Sign in… on the table (or in Get a table from a git repository…). Help, Keep a table on GitHub or GitLab, shows how to make one."
                .into()
        }
    } else if lower.contains("403")
        || lower.contains("write access")
        || lower.contains("not allowed to push")
        || lower.contains("protected branch")
        || lower.contains("read-only")
    {
        "This computer may read the repository but not publish to it. Press Sign in… on the table and paste an access token that may write (Contents: Read and write on GitHub, write_repository on GitLab), or ask the repository's owner for write access."
            .into()
    } else if lower.contains("exceeds") || lower.contains("file size limit") || lower.contains("too large") {
        "A file is too large for the repository. Keep large videos and rasters with Git LFS (see the table template's README), then publish again."
            .into()
    } else if lower.contains("not found") || lower.contains("does not exist") {
        if signed {
            "There is no repository at that address, or this computer's access token does not include it.".into()
        } else {
            "There is no repository at that address, or it is private: paste an access token with it.".into()
        }
    } else if ["fetch-pack", "index-pack", "early eof", "unexpected disconnect", "connection reset", "rpc failed", "remote end hung up"]
        .iter()
        .any(|cut| lower.contains(cut))
    {
        "The download was cut off partway, usually a network hiccup. Try again.".into()
    } else if lower.contains("could not resolve host") || lower.contains("unable to access") {
        "The repository could not be reached. Check the network.".into()
    } else {
        said.lines().last().unwrap_or("git failed").to_string()
    }
}

/// An address without the sign-in in it, for showing.
pub fn shown(remote: &str) -> String {
    let rest = remote.split_once("://").map_or(remote, |(_, rest)| rest);
    let rest = rest.rsplit_once('@').map_or(rest, |(_, host)| host);
    rest.trim_end_matches(".git").trim_end_matches('/').to_string()
}

/// The folder name a repository address suggests: `.../chalmers-table.git` → `chalmers-table`.
pub fn folder_for(remote: &str) -> Option<String> {
    let last = shown(remote).rsplit(['/', ':', '\\']).next()?.to_string();
    let clean: String = last.chars().filter(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | ' ' | '.')).collect();
    (!clean.trim().is_empty() && clean != "." && clean != "..").then(|| clean.trim().to_string())
}

/// Whether the folder is a table that follows a repository.
pub fn follows(table: &Path) -> bool {
    table.join(".git").exists()
}

/// Gets the table at `remote` into a new folder in `into`. Large files kept with Git LFS come
/// too when Git LFS is installed; a table that needs it says so when it is not.
///
/// `token` is one pasted in Home for a private repository: it goes with this clone and, once the
/// table is here, is kept for the server so Update and Publish use it too.
pub fn clone(remote: &str, into: &Path, token: Option<&str>, progress: &dyn Fn(Progress)) -> Result<PathBuf, String> {
    let fresh = match token.map(str::trim).filter(|t| !t.is_empty()) {
        Some(token) => {
            let host = host_of(remote).ok_or(
                "An access token works with an address that starts with https://. Copy the address from the HTTPS choice of the repository's Clone button.",
            )?;
            Some((host.clone(), Signin::new(&host, token)))
        }
        None => None,
    };
    let name = folder_for(remote).ok_or("That does not look like a repository's address.")?;
    let mut target = into.join(&name);
    let mut n = 2;
    while target.exists() {
        target = into.join(format!("{name} {n}"));
        n += 1;
    }
    std::fs::create_dir_all(into).map_err(|e| e.to_string())?;
    let target_text = target.to_string_lossy().to_string();
    // `--progress`: git only reports how far it is to a terminal unless asked (#812).
    let args = ["clone", "--progress", "--", remote, &target_text];
    let signin = match &fresh {
        Some((_, signin)) => Some(signin.clone()),
        None => kept_signin(None, &args),
    };
    if let Err(e) = run_watched(None, &args, signin.as_ref(), progress) {
        let _ = std::fs::remove_dir_all(&target);
        return Err(e);
    }
    if !target.join("site.json").is_file() {
        let _ = std::fs::remove_dir_all(&target);
        return Err("That repository is not a table: it has no site.json at the top.".into());
    }
    if let Some((host, signin)) = &fresh {
        mrs_host::git_signin::save(host, &signin.token).map_err(|e| {
            format!("The table is here, but this computer could not keep the access token ({e}). Press Sign in… on its card.")
        })?;
    }
    lfs_check(&target, progress)?;
    Ok(target)
}

/// A table whose large files are in Git LFS needs Git LFS here, or its videos and rasters are
/// only pointers.
fn lfs_check(table: &Path, progress: &dyn Fn(Progress)) -> Result<(), String> {
    let uses_lfs = std::fs::read_to_string(table.join(".gitattributes")).is_ok_and(|a| a.contains("filter=lfs"));
    if uses_lfs && git(Some(table), &["lfs", "version"], Duration::from_secs(20)).is_err() {
        return Err("This table keeps its large files with Git LFS, which is not installed here. Install Git LFS (git-lfs.com), then press Update on the table.".into());
    }
    if uses_lfs {
        progress(Progress { step: "Downloading the large files", percent: None, detail: String::new() });
        let signin = kept_signin(Some(table), &["lfs", "pull"]);
        run_watched(Some(table), &["lfs", "pull"], signin.as_ref(), progress)?;
    }
    Ok(())
}

/// Asks the repository what is new. Reaches the network; a few seconds at most.
pub fn state(table: &Path) -> GitState {
    let remote = git(Some(table), &["remote", "get-url", "origin"], Duration::from_secs(10)).unwrap_or_default();
    let changed_here = changed_here(table);
    let fetched = git(Some(table), &["fetch", "--quiet", "origin"], Duration::from_secs(30));
    let count = |range: &str| {
        fetched
            .as_ref()
            .ok()
            .and_then(|_| git(Some(table), &["rev-list", "--count", range], Duration::from_secs(10)).ok())
            .and_then(|n| n.parse().ok())
    };
    let behind = count("HEAD..@{u}");
    let ahead = count("@{u}..HEAD").unwrap_or(0);
    let host = host_of(&remote);
    let signed_in = host.as_deref().is_some_and(mrs_host::git_signin::has);
    GitState { remote: shown(&remote), behind, changed_here, ahead, problem: fetched.err(), host, signed_in, by_itself: by_itself(table) }
}

/// Where Update by itself is kept (#1137): per computer, never published.
pub const BY_ITSELF: &str = ".mrstudio/update-by-itself.json";

/// Whether this computer updates the table by itself, on start and on Present (#1137).
pub fn by_itself(table: &Path) -> bool {
    std::fs::read_to_string(table.join(BY_ITSELF))
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|v| v.get("on")?.as_bool())
        .unwrap_or(false)
}

/// Turns Update by itself on or off for this computer (#1137).
pub fn set_by_itself(table: &Path, on: bool) -> Result<(), String> {
    let file = table.join(BY_ITSELF);
    if !on {
        return match std::fs::remove_file(&file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("could not turn it off: {e}")),
            _ => Ok(()),
        };
    }
    if let Some(folder) = file.parent() {
        std::fs::create_dir_all(folder).map_err(|e| format!("could not keep the choice: {e}"))?;
    }
    std::fs::write(&file, "{ \"on\": true }\n").map_err(|e| format!("could not keep the choice: {e}"))
}

/// What Update by itself did (#1137), in words for the operator's notes and Home.
#[derive(Clone, Debug, PartialEq)]
pub enum ByItself {
    /// The switch is off, or the table does not follow a repository.
    Off,
    /// Already the newest version.
    Current,
    /// Took this many new versions.
    Took(u32),
    /// Did not update, and why: changed here, or the repository could not be reached.
    Kept(String),
}

/// Update by itself (#1137): takes the newest version when the switch is on. Never over a
/// change made here, and a repository out of reach only leaves the table as it is.
pub fn update_by_itself(table: &Path) -> ByItself {
    if !follows(table) || !by_itself(table) {
        return ByItself::Off;
    }
    match update(table) {
        Ok(0) => ByItself::Current,
        Ok(n) => ByItself::Took(n),
        Err(why) => ByItself::Kept(why),
    }
}

/// What belongs to this computer and is never published: calibration, history, caches.
fn this_computers(path: &str) -> bool {
    mrs_site::package::KEPT_ON_UPDATE.iter().any(|kept| path == *kept || path.starts_with(&format!("{kept}/")))
}

/// The pathspec arguments that name exactly `files` (from [`changed_here`], so never this
/// computer's own), for `git add` and `git stash`. They go through a file in the repository's
/// git folder, so a long list never meets the command line's limit, each taken literally.
///
/// Not `:(exclude)calibration.json` and the like: when the table's .gitignore lists those files
/// too (the site template does), git refuses an exclude that names an ignored file that is
/// there ("The following paths are ignored…") and stops with an error after half the work.
fn only_these(table: &Path, files: &[String]) -> Result<Vec<String>, String> {
    let list = git(Some(table), &["rev-parse", "--git-path", "mrs-changed-here"], Duration::from_secs(10))?;
    let list = table.join(list.trim());
    let named: String = files.iter().map(|f| format!(":(literal){f}\0")).collect();
    std::fs::write(&list, named).map_err(|e| format!("could not list the changed files: {e}"))?;
    Ok(vec![format!("--pathspec-from-file={}", list.display()), "--pathspec-file-nul".to_string()])
}

/// Files changed, added or removed here, leaving out what is this computer's own. Files the
/// table's .gitignore leaves out (caches, node_modules) are not listed either.
fn changed_here(table: &Path) -> Vec<String> {
    let listed =
        git(Some(table), &["status", "--porcelain=v1", "-z", "--untracked-files=all"], Duration::from_secs(10)).unwrap_or_default();
    let mut entries = listed.split('\0');
    let mut files = Vec::new();
    // Data marked to stay on this computer is never published.
    let site = mrs_site::Site::load(table).ok();
    let stays = |path: &str| site.as_ref().is_some_and(|s| mrs_site::stays_here(s, path));
    while let Some(entry) = entries.next() {
        let Some((code, path)) = entry.get(..3).zip(entry.get(3..)) else { continue };
        // A move lists where it came from next.
        if code.starts_with('R') || code.starts_with('C') {
            entries.next();
        }
        if !path.is_empty() && !this_computers(path) && !stays(path) {
            files.push(path.to_string());
        }
    }
    files
}

/// Takes the repository's newest version. Refused when the table was changed here: this
/// computer follows the repository and does not merge.
pub fn update(table: &Path) -> Result<u32, String> {
    let before = state(table);
    if let Some(problem) = before.problem {
        return Err(problem);
    }
    if !before.changed_here.is_empty() || before.ahead > 0 {
        return Err(format!(
            "This table was changed on this computer ({}), so it is not updated over. Publish it first, or choose what to keep.",
            if before.changed_here.is_empty() { "a version not yet sent".to_string() } else { before.changed_here.join(", ") }
        ));
    }
    let behind = before.behind.unwrap_or(0);
    if behind > 0 {
        fast_forward(table)?;
        // With AutoSave off, the repository's version is the saved one now (#931).
        mrs_site::autosave::follow(table);
    }
    Ok(behind)
}

fn fast_forward(table: &Path) -> Result<(), String> {
    git(Some(table), &["merge", "--ff-only", "@{u}"], Duration::from_secs(120)).map_err(|_| {
        "The repository's history changed in a way this computer cannot follow. Get the table again from the repository.".to_string()
    })?;
    lfs_check(table, &|_| {})
}

/// Why Publish did not go ahead, so Home can offer the way on.
#[derive(Debug, PartialEq)]
pub enum NotPublished {
    /// The repository has newer versions; take them first (or choose what to keep).
    Newer(u32),
    /// Nothing changed here.
    Nothing,
    /// AutoSave is off and the editor has changes not yet saved (#931).
    Unsaved,
    /// Anything else, in words.
    Said(String),
}

impl NotPublished {
    /// For Home: `newer:N` and `nothing` it acts on; anything else it shows.
    pub fn words(&self) -> String {
        match self {
            Self::Newer(n) => format!("newer:{n}"),
            Self::Nothing => "nothing".into(),
            Self::Unsaved => "unsaved".into(),
            Self::Said(said) => said.clone(),
        }
    }
}

impl From<String> for NotPublished {
    fn from(said: String) -> Self {
        Self::Said(said)
    }
}

/// Publish (#776): sends what changed here to the repository as one new version with the
/// author's note. Refused, with nothing changed, when the repository has something newer;
/// never forces and never merges. When sending fails, the version is taken back so the table
/// is as it was and Publish can be pressed again.
pub fn publish(table: &Path, note: &str) -> Result<usize, NotPublished> {
    let note = note.trim();
    let before = state(table);
    if let Some(problem) = before.problem {
        return Err(problem.into());
    }
    // AutoSave off (#931): only saved work is published. Home says to Save or Discard first.
    if mrs_site::autosave::unsaved(table) {
        return Err(NotPublished::Unsaved);
    }
    let newer = before.behind.unwrap_or(0);
    if newer > 0 {
        return Err(NotPublished::Newer(newer));
    }
    if before.changed_here.is_empty() && before.ahead == 0 {
        return Err(NotPublished::Nothing);
    }
    let uses_lfs = std::fs::read_to_string(table.join(".gitattributes")).is_ok_and(|a| a.contains("filter=lfs"));
    if uses_lfs && git(Some(table), &["lfs", "version"], Duration::from_secs(20)).is_err() {
        return Err("This table keeps its large files with Git LFS, which is not installed here. Install Git LFS (git-lfs.com), then publish again."
            .to_string()
            .into());
    }
    let branch = git(Some(table), &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], Duration::from_secs(10))
        .ok()
        .and_then(|u| u.strip_prefix("origin/").map(str::to_string))
        .ok_or_else(|| {
            NotPublished::Said("This table does not follow a branch of its repository. Get it again from the repository.".into())
        })?;
    let made = !before.changed_here.is_empty();
    if made {
        if note.is_empty() {
            return Err("Write a short note on what changed.".to_string().into());
        }
        // Only what changed here goes in, never this computer's own files.
        git(Some(table), &["reset", "-q"], Duration::from_secs(30))?;
        let mut add = vec!["add".to_string(), "--all".to_string()];
        add.extend(only_these(table, &changed_here(table))?);
        let add: Vec<&str> = add.iter().map(String::as_str).collect();
        if let Err(said) = git(Some(table), &add, Duration::from_secs(300)) {
            let _ = git(Some(table), &["reset", "-q"], Duration::from_secs(30));
            return Err(said.into());
        }
        let mut commit = who(table);
        commit.extend(["commit", "-q", "-m", note].map(str::to_string));
        let commit: Vec<&str> = commit.iter().map(String::as_str).collect();
        git(Some(table), &commit, Duration::from_secs(60))?;
    }
    let target = format!("HEAD:refs/heads/{branch}");
    if let Err(said) = git(Some(table), &["push", "--quiet", "origin", &target], Duration::from_secs(600)) {
        if made {
            // Back to "changed here", so nothing is lost and Publish can be pressed again.
            let _ = git(Some(table), &["reset", "-q", "--soft", "HEAD~1"], Duration::from_secs(30));
            let _ = git(Some(table), &["reset", "-q"], Duration::from_secs(30));
        }
        let lower = said.to_ascii_lowercase();
        if lower.contains("rejected") || lower.contains("fetch first") || lower.contains("non-fast-forward") {
            let newer = state(table).behind.unwrap_or(1).max(1);
            return Err(NotPublished::Newer(newer));
        }
        return Err(said.into());
    }
    let _ = git(Some(table), &["fetch", "--quiet", "origin"], Duration::from_secs(30));
    Ok(before.changed_here.len())
}

/// Who a version is from: git's own setting, or this computer's user when git has none, so a
/// computer where git was never set up can still publish.
fn who(table: &Path) -> Vec<String> {
    let set = |key: &str| git(Some(table), &["config", key], Duration::from_secs(10)).is_ok_and(|v| !v.trim().is_empty());
    let user = std::env::var("USER").or_else(|_| std::env::var("USERNAME")).unwrap_or_else(|_| "author".into());
    let mut args = Vec::new();
    if !set("user.name") {
        args.extend(["-c".to_string(), format!("user.name={user} (MR Studio)")]);
    }
    if !set("user.email") {
        let local: String = user.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_')).collect();
        args.extend(["-c".to_string(), format!("user.email={}@mr-studio.invalid", if local.is_empty() { "author" } else { &local })]);
    }
    args
}

/// Take the repository's version: what changed here is set aside and the table becomes the
/// repository's newest. Set aside means kept where Home can find it (#932): the changed files
/// are copied to `.mrstudio/set-aside/<time>/` first, and git keeps them too. This computer's
/// own files stay. Home first makes a Duplicate when the author chose to keep their version too.
pub fn take_theirs(table: &Path) -> Result<u32, String> {
    let before = state(table);
    if let Some(problem) = before.problem {
        return Err(problem);
    }
    if !before.changed_here.is_empty() {
        keep_aside(table, &before.changed_here)?;
        // Nothing staged, so a move shows as the file gone and the file new, both set aside.
        git(Some(table), &["reset", "-q"], Duration::from_secs(30))?;
        let mut stash = who(table);
        stash.extend(
            ["stash", "push", "--quiet", "--include-untracked", "-m", "Set aside by MR Studio: Take the repository's version"]
                .map(str::to_string),
        );
        stash.extend(only_these(table, &changed_here(table))?);
        let stash: Vec<&str> = stash.iter().map(String::as_str).collect();
        git(Some(table), &stash, Duration::from_secs(120))?;
    }
    if before.ahead > 0 {
        git(Some(table), &["reset", "-q", "--keep", "@{u}"], Duration::from_secs(120))?;
        lfs_check(table, &|_| {})?;
    } else if before.behind.unwrap_or(0) > 0 {
        fast_forward(table)?;
    }
    // With AutoSave off, the repository's version is the saved one now (#931).
    mrs_site::autosave::follow(table);
    Ok(before.behind.unwrap_or(0))
}

/// Where set-aside changes are kept (#932): per computer, never published.
pub const SET_ASIDE: &str = ".mrstudio/set-aside";

/// One set of changes set aside, as Home lists it.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct SetAside {
    /// Its folder's name, which sorts by time: `2026-12-02 18-45-03`.
    pub id: String,
    /// When, in seconds since 1970, UTC.
    pub at: u64,
    /// The files changed or added here then, relative to the table.
    pub files: Vec<String>,
    /// The files removed here then.
    #[serde(default)]
    pub removed: Vec<String>,
}

/// Copies what changed here to `.mrstudio/set-aside/<time>/files/`, with `about.json`.
fn keep_aside(table: &Path, changed: &[String]) -> Result<SetAside, String> {
    let at = mrs_site::autosave::now();
    let mut id = mrs_site::autosave::stamp(at);
    let base = table.join(SET_ASIDE);
    if base.join(&id).exists() {
        id = (2..).map(|n| format!("{id} {n}")).find(|n| !base.join(n).exists()).unwrap_or(id);
    }
    let folder = base.join(&id);
    let mut kept = SetAside { id, at, ..Default::default() };
    for file in changed {
        let from = table.join(file);
        if from.is_file() {
            let to = folder.join("files").join(file);
            if let Some(parent) = to.parent() {
                std::fs::create_dir_all(parent).map_err(|e| format!("could not keep the changes aside: {e}"))?;
            }
            std::fs::copy(&from, &to).map_err(|e| format!("could not keep {file} aside: {e}"))?;
            kept.files.push(file.clone());
        } else if !from.exists() {
            kept.removed.push(file.clone());
        }
    }
    std::fs::create_dir_all(&folder).map_err(|e| format!("could not keep the changes aside: {e}"))?;
    let about = serde_json::to_string_pretty(&kept).map_err(|e| e.to_string())?;
    std::fs::write(folder.join("about.json"), about).map_err(|e| format!("could not keep the changes aside: {e}"))?;
    Ok(kept)
}

/// The changes set aside on this computer, newest first.
pub fn set_aside(table: &Path) -> Vec<SetAside> {
    let Ok(entries) = std::fs::read_dir(table.join(SET_ASIDE)) else { return Vec::new() };
    let mut list: Vec<SetAside> = entries
        .flatten()
        .filter_map(|e| serde_json::from_str::<SetAside>(&std::fs::read_to_string(e.path().join("about.json")).ok()?).ok())
        .collect();
    list.sort_by(|a, b| b.id.cmp(&a.id));
    list
}

/// One set-aside folder, refusing names that would leave it.
fn aside_folder(table: &Path, id: &str) -> Result<PathBuf, String> {
    if id.is_empty() || id.contains(['/', '\\']) || id.contains("..") {
        return Err("That is not a set of set-aside changes.".into());
    }
    let folder = table.join(SET_ASIDE).join(id);
    if !folder.join("about.json").is_file() {
        return Err("Those set-aside changes are no longer on this computer.".into());
    }
    Ok(folder)
}

/// Lays set-aside changes over `into` (a copy of the table): its files back, its removals again.
pub fn lay_aside_over(table: &Path, id: &str, into: &Path) -> Result<SetAside, String> {
    let folder = aside_folder(table, id)?;
    let about: SetAside =
        serde_json::from_str(&std::fs::read_to_string(folder.join("about.json")).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    for file in &about.files {
        let to = into.join(file);
        if let Some(parent) = to.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        std::fs::copy(folder.join("files").join(file), &to).map_err(|e| format!("could not bring back {file}: {e}"))?;
    }
    for file in &about.removed {
        let _ = std::fs::remove_file(into.join(file));
    }
    Ok(about)
}

/// Deletes one set of set-aside changes.
pub fn forget_aside(table: &Path, id: &str) -> Result<(), String> {
    let folder = aside_folder(table, id)?;
    std::fs::remove_dir_all(folder).map_err(|e| format!("could not delete them: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(dir: &Path, args: &[&str]) {
        let ok = Command::new("git")
            .args(["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "init.defaultBranch=main"])
            .args(args)
            .current_dir(dir)
            .output()
            .unwrap()
            .status
            .success();
        assert!(ok, "git {args:?}");
    }

    #[test]
    fn git_progress_lines_are_read_in_words() {
        let p = progress_of("Receiving objects:  45% (123/456), 12.30 MiB | 2.10 MiB/s").unwrap();
        assert_eq!((p.step, p.percent, p.detail.as_str()), ("Downloading", Some(45), "12.30 MiB | 2.10 MiB/s"));
        let p = progress_of("remote: Compressing objects: 100% (80/80), done.").unwrap();
        assert_eq!((p.step, p.percent), ("Asking the repository", Some(100)));
        assert_eq!(progress_of("Resolving deltas:   7% (1/14)").unwrap().step, "Unpacking");
        assert!(progress_of("Cloning into 'table'...").is_none());
        assert!(progress_of("fatal: repository not found").is_none());
    }

    #[test]
    fn a_table_comes_from_a_repository_and_follows_it() {
        if Command::new("git").arg("--version").output().is_err() {
            return;
        }
        let dir = std::env::temp_dir().join(format!("mrs-git-tables-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        // The repository, as a team would keep it.
        let work = dir.join("work");
        mrs_site::create::create(&work, "Chalmers", 11.97, 57.69, 400.0, 300.0, 0.0).unwrap();
        run(&work, &["init", "-q"]);
        run(&work, &["add", "."]);
        run(&work, &["commit", "-qm", "first"]);
        let remote = dir.join("chalmers-table.git");
        run(&dir, &["clone", "-q", "--bare", "work", "chalmers-table.git"]);
        run(&work, &["remote", "add", "origin", remote.to_str().unwrap()]);

        let here = clone(remote.to_str().unwrap(), &dir.join("sites"), None, &|_| {}).unwrap();
        assert_eq!(here.file_name().unwrap(), "chalmers-table");
        assert!(follows(&here));
        assert_eq!(state(&here).behind, Some(0));

        // A new version is published.
        std::fs::write(work.join("notes.md"), "new").unwrap();
        run(&work, &["add", "."]);
        run(&work, &["commit", "-qm", "second"]);
        run(&work, &["push", "-q", "origin", "HEAD:main"]);
        assert_eq!(state(&here).behind, Some(1));
        // Calibration is this computer's: it does not stop an update.
        std::fs::write(here.join("calibration.json"), "{}").unwrap();
        assert_eq!(update(&here).unwrap(), 1);
        assert!(here.join("notes.md").is_file());

        // A table changed here is not updated over.
        std::fs::write(work.join("notes.md"), "newer").unwrap();
        run(&work, &["commit", "-qam", "third"]);
        run(&work, &["push", "-q", "origin", "HEAD:main"]);
        std::fs::write(here.join("site.json"), std::fs::read_to_string(here.join("site.json")).unwrap() + " ").unwrap();
        let refused = update(&here).unwrap_err();
        assert!(refused.contains("site.json"), "{refused}");

        // Update by itself (#1137): off until turned on, kept with this computer's files, and
        // never over a change made here.
        assert_eq!(update_by_itself(&here), ByItself::Off);
        set_by_itself(&here, true).unwrap();
        assert!(state(&here).by_itself);
        assert!(!state(&here).changed_here.iter().any(|f| f.contains("update-by-itself")));
        assert!(matches!(update_by_itself(&here), ByItself::Kept(why) if why.contains("site.json")));
        run(&here, &["checkout", "-q", "--", "site.json"]);
        assert_eq!(update_by_itself(&here), ByItself::Took(1));
        assert_eq!(update_by_itself(&here), ByItself::Current);
        set_by_itself(&here, false).unwrap();
        set_by_itself(&here, false).unwrap();
        assert!(!by_itself(&here));

        assert!(clone(dir.join("nothing.git").to_str().unwrap(), &dir.join("sites"), None, &|_| {}).is_err());
        assert!(plain("fatal: fetch-pack: invalid index-pack output", false).contains("Try again"));
        assert!(plain("error: RPC failed; curl 18 transfer closed\nfatal: early EOF", false).contains("cut off"));
        assert_eq!(shown("https://oauth2:secret@git.chalmers.se/group/table.git"), "git.chalmers.se/group/table");
        assert_eq!(folder_for("git@github.com:me/lindholmen.git").as_deref(), Some("lindholmen"));
        assert_eq!(folder_for(r"C:\Users\me\chalmers-table.git").as_deref(), Some("chalmers-table"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_change_made_here_is_published_and_never_merged() {
        if Command::new("git").arg("--version").output().is_err() {
            return;
        }
        let dir = std::env::temp_dir().join(format!("mrs-git-publish-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let work = dir.join("work");
        mrs_site::create::create(&work, "Lindholmen", 11.94, 57.71, 400.0, 300.0, 0.0).unwrap();
        run(&work, &["init", "-q"]);
        run(&work, &["add", "."]);
        run(&work, &["commit", "-qm", "first"]);
        // As the site template has it: this computer's own files are ignored too (#748: git
        // refused an exclude that named an ignored file, and Publish stopped).
        std::fs::write(work.join(".gitignore"), ".cache/\ncalibration.json\n.mrstudio/\n").unwrap();
        run(&work, &["add", "."]);
        run(&work, &["commit", "-qm", "ignore"]);
        run(&dir, &["clone", "-q", "--bare", "work", "lindholmen.git"]);
        let remote = dir.join("lindholmen.git");
        let remote = remote.to_str().unwrap();
        // The author's computer and the studio computer.
        let author = clone(remote, &dir.join("author"), None, &|_| {}).unwrap();
        let studio = clone(remote, &dir.join("studio"), None, &|_| {}).unwrap();
        let edit = |table: &Path, text: &str| std::fs::write(table.join("notes.md"), text).unwrap();

        assert_eq!(publish(&author, "nothing yet"), Err(NotPublished::Nothing));
        edit(&author, "the sun moved");
        std::fs::create_dir_all(author.join("data")).unwrap();
        std::fs::write(author.join("data/new place.geojson"), "{}").unwrap();
        std::fs::write(author.join("calibration.json"), "{\"corners\":[\"author\"]}").unwrap();
        std::fs::create_dir_all(author.join(".mrstudio")).unwrap();
        std::fs::write(author.join(".mrstudio/thumbnail.jpg"), "jpg").unwrap();
        let mut changed = state(&author).changed_here;
        changed.sort();
        assert_eq!(changed, ["data/new place.geojson", "notes.md"]);
        assert!(matches!(publish(&author, "  "), Err(NotPublished::Said(_))));
        assert_eq!(publish(&author, "Moved the sun").unwrap(), 2);
        let after = state(&author);
        assert!(after.changed_here.is_empty() && after.ahead == 0 && after.behind == Some(0), "{after:?}");

        // The studio computer takes it; the author's calibration and history stayed behind.
        std::fs::write(studio.join("calibration.json"), "{\"corners\":[\"studio\"]}").unwrap();
        assert_eq!(update(&studio).unwrap(), 1);
        assert!(studio.join("data/new place.geojson").is_file());
        assert!(!studio.join(".mrstudio/thumbnail.jpg").exists());
        assert!(std::fs::read_to_string(studio.join("calibration.json")).unwrap().contains("studio"));

        // Both changed it: Publish and Update both refuse, nothing merges.
        edit(&author, "second");
        publish(&author, "Second").unwrap();
        edit(&studio, "changed at the studio");
        assert_eq!(publish(&studio, "Mine"), Err(NotPublished::Newer(1)));
        assert!(update(&studio).is_err());
        assert_eq!(std::fs::read_to_string(studio.join("notes.md")).unwrap(), "changed at the studio");
        // Take theirs: the studio's own files stay, its change is set aside.
        assert_eq!(take_theirs(&studio).unwrap(), 1);
        assert_eq!(std::fs::read_to_string(studio.join("notes.md")).unwrap(), "second");
        assert!(state(&studio).changed_here.is_empty());
        assert!(std::fs::read_to_string(studio.join("calibration.json")).unwrap().contains("studio"));
        // Set aside where Home finds it (#932), and laid over a copy it comes back.
        let kept = set_aside(&studio);
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0].files, ["notes.md"]);
        let copy = dir.join("studio copy");
        std::fs::create_dir_all(&copy).unwrap();
        std::fs::write(copy.join("notes.md"), "second").unwrap();
        lay_aside_over(&studio, &kept[0].id, &copy).unwrap();
        assert_eq!(std::fs::read_to_string(copy.join("notes.md")).unwrap(), "changed at the studio");
        assert!(lay_aside_over(&studio, "../..", &copy).is_err());

        // Go back to the repository's version when only this computer changed (#932): a removed
        // file is set aside as removed, and comes back.
        std::fs::remove_file(studio.join("notes.md")).unwrap();
        std::fs::write(studio.join("extra.md"), "new here").unwrap();
        take_theirs(&studio).unwrap();
        assert!(studio.join("notes.md").is_file() && !studio.join("extra.md").exists());
        let kept = set_aside(&studio);
        assert_eq!(kept.len(), 2, "newest first");
        assert_eq!(
            (kept[0].files.as_slice(), kept[0].removed.as_slice()),
            (["extra.md".to_string()].as_slice(), ["notes.md".to_string()].as_slice())
        );
        forget_aside(&studio, &kept[1].id).unwrap();
        assert_eq!(set_aside(&studio).len(), 1);

        // AutoSave off (#931): only saved work is published; Update moves the save point.
        mrs_site::autosave::set(&author, false).unwrap();
        let site = std::fs::read_to_string(author.join("site.json")).unwrap();
        std::fs::write(author.join("site.json"), site.replace("Lindholmen", "Lindholmen draft")).unwrap();
        assert_eq!(publish(&author, "Draft"), Err(NotPublished::Unsaved));
        mrs_site::autosave::discard(&author).unwrap();
        assert!(state(&author).changed_here.is_empty(), "Discard leaves git nothing to see");
        mrs_site::autosave::set(&studio, false).unwrap();
        edit(&author, "fourth");
        publish(&author, "Fourth").unwrap();
        assert_eq!(update(&studio).unwrap(), 1);
        assert!(!mrs_site::autosave::unsaved(&studio));

        // A repository that refuses (no write access): the table is as it was, ready to try again.
        let hook = dir.join("lindholmen.git/hooks/pre-receive");
        std::fs::write(&hook, "#!/bin/sh\necho 'You are not allowed to push code to this project.' >&2\nexit 1\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        edit(&author, "third");
        let Err(NotPublished::Said(said)) = publish(&author, "Third") else { panic!("published past a refusing repository") };
        assert!(said.contains("write access"), "{said}");
        let back = state(&author);
        assert_eq!((back.changed_here.as_slice(), back.ahead), (["notes.md".to_string()].as_slice(), 0));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_token_signs_in_to_its_https_server_only() {
        assert_eq!(host_of("https://git.chalmers.se/group/table.git").as_deref(), Some("git.chalmers.se"));
        assert_eq!(host_of("https://oauth2:abc@GitHub.com/team/table").as_deref(), Some("github.com"));
        assert_eq!(host_of("git@github.com:team/table.git"), None);
        assert_eq!(host_of("http://example.com/table.git"), None);
        assert_eq!(Signin::new("github.com", " t ").user, "x-access-token");
        assert_eq!(Signin::new("git.chalmers.se", "t").user, "oauth2");
        assert!(reaches_server(&["fetch", "--quiet", "origin"]) && !reaches_server(&["status"]));
        // A token pasted for an SSH address is refused before anything runs.
        let into = std::env::temp_dir().join(format!("mrs-git-ssh-{}", std::process::id()));
        assert!(clone("git@github.com:team/table.git", &into, Some("token"), &|_| {}).unwrap_err().contains("https://"));
    }

    #[test]
    fn git_gets_the_token_from_the_helper_and_not_the_command_line() {
        if Command::new("git").arg("--version").output().is_err() {
            return;
        }
        let signin = Signin::new("git.chalmers.se", "glpat-secret");
        let mut child = Command::new("git")
            .args(["-c", "credential.helper=", "-c", HELPER, "credential", "fill"])
            .env("MRS_GIT_USER", &signin.user)
            .env("MRS_GIT_TOKEN", &signin.token)
            .env("GIT_TERMINAL_PROMPT", "0")
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        use std::io::Write as _;
        child.stdin.take().unwrap().write_all(b"protocol=https\nhost=git.chalmers.se\n\n").unwrap();
        let said = String::from_utf8(child.wait_with_output().unwrap().stdout).unwrap();
        assert!(said.contains("username=oauth2\n") && said.contains("password=glpat-secret\n"), "{said}");
        assert!(!HELPER.contains("glpat"));
    }

    #[test]
    fn sign_in_failures_say_what_to_do() {
        let without = plain("fatal: could not read Username for 'https://git.chalmers.se': terminal prompts disabled", false);
        assert!(without.contains("Sign in…") && without.contains("access token"));
        let refused = plain("remote: HTTP Basic: Access denied\nfatal: Authentication failed", true);
        assert!(refused.contains("did not accept"));
        assert!(plain("remote: Repository not found.", true).contains("token does not include it"));
    }
}
