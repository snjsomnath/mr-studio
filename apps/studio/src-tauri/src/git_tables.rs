//! Tables kept in a git repository (#570): Home gets one from a repository's address, picks up
//! new versions from it, and (#776) publishes a change made here back to it.
//!
//! Nothing here ever merges. Update is fast-forward only and refused when the table was changed
//! here; Publish is refused when the repository has something newer and never force-pushes.
//! When both happened, the author chooses: keep this computer's version as a separate table
//! (Duplicate) and take the repository's, or just take the repository's. One computer authors a
//! table; the others follow it. Nothing happens while the table is on the screens, and only
//! when someone presses a button. Signing in is git's own (Git Credential Manager, an SSH key
//! or a token in the address), so no password passes through MR Studio. What belongs to this
//! computer (calibration, .mrstudio, .cache) is never published and is left as it is.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use serde::Serialize;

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
}

fn git(dir: Option<&Path>, args: &[&str], timeout: Duration) -> Result<String, String> {
    let mut command = Command::new("git");
    if let Some(dir) = dir {
        command.current_dir(dir);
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
        Err(plain(said.trim()))
    }
}

/// Git's own words, made into advice where we know what they mean.
fn plain(said: &str) -> String {
    let lower = said.to_ascii_lowercase();
    if lower.contains("authentication") || lower.contains("could not read username") || lower.contains("permission denied") {
        "The repository wants a sign-in. Sign in once with git on this computer (or use an address with a read-only token), then try again."
            .into()
    } else if lower.contains("403")
        || lower.contains("write access")
        || lower.contains("not allowed to push")
        || lower.contains("protected branch")
        || lower.contains("read-only")
    {
        "This computer may read the repository but not publish to it. Ask its owner for write access, or sign in with an account that has it."
            .into()
    } else if lower.contains("exceeds") || lower.contains("file size limit") || lower.contains("too large") {
        "A file is too large for the repository. Keep large videos and rasters with Git LFS (see the table template's README), then publish again."
            .into()
    } else if lower.contains("not found") || lower.contains("does not exist") {
        "There is no repository at that address, or this computer may not read it.".into()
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
pub fn clone(remote: &str, into: &Path) -> Result<PathBuf, String> {
    let name = folder_for(remote).ok_or("That does not look like a repository's address.")?;
    let mut target = into.join(&name);
    let mut n = 2;
    while target.exists() {
        target = into.join(format!("{name} {n}"));
        n += 1;
    }
    std::fs::create_dir_all(into).map_err(|e| e.to_string())?;
    let target_text = target.to_string_lossy().to_string();
    git(None, &["clone", "--", remote, &target_text], Duration::from_secs(600))?;
    if !target.join("site.json").is_file() {
        let _ = std::fs::remove_dir_all(&target);
        return Err("That repository is not a table: it has no site.json at the top.".into());
    }
    lfs_check(&target)?;
    Ok(target)
}

/// A table whose large files are in Git LFS needs Git LFS here, or its videos and rasters are
/// only pointers.
fn lfs_check(table: &Path) -> Result<(), String> {
    let uses_lfs = std::fs::read_to_string(table.join(".gitattributes")).is_ok_and(|a| a.contains("filter=lfs"));
    if uses_lfs && git(Some(table), &["lfs", "version"], Duration::from_secs(20)).is_err() {
        return Err("This table keeps its large files with Git LFS, which is not installed here. Install Git LFS (git-lfs.com), then press Update on the table.".into());
    }
    if uses_lfs {
        git(Some(table), &["lfs", "pull"], Duration::from_secs(600))?;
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
    GitState { remote: shown(&remote), behind, changed_here, ahead, problem: fetched.err() }
}

/// What belongs to this computer and is never published: calibration, history, caches.
fn this_computers(path: &str) -> bool {
    mrs_site::package::KEPT_ON_UPDATE.iter().any(|kept| path == *kept || path.starts_with(&format!("{kept}/")))
}

/// `git add` and `git stash` leave this computer's own files alone.
const NOT_THIS_COMPUTERS: [&str; 5] = ["--", ".", ":(exclude)calibration.json", ":(exclude).mrstudio", ":(exclude).cache"];

/// Files changed, added or removed here, leaving out what is this computer's own. Files the
/// table's .gitignore leaves out (caches, node_modules) are not listed either.
fn changed_here(table: &Path) -> Vec<String> {
    let listed =
        git(Some(table), &["status", "--porcelain=v1", "-z", "--untracked-files=all"], Duration::from_secs(10)).unwrap_or_default();
    let mut entries = listed.split('\0');
    let mut files = Vec::new();
    while let Some(entry) = entries.next() {
        let Some((code, path)) = entry.get(..3).zip(entry.get(3..)) else { continue };
        // A move lists where it came from next.
        if code.starts_with('R') || code.starts_with('C') {
            entries.next();
        }
        if !path.is_empty() && !this_computers(path) {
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
    }
    Ok(behind)
}

fn fast_forward(table: &Path) -> Result<(), String> {
    git(Some(table), &["merge", "--ff-only", "@{u}"], Duration::from_secs(120)).map_err(|_| {
        "The repository's history changed in a way this computer cannot follow. Get the table again from the repository.".to_string()
    })?;
    lfs_check(table)
}

/// Why Publish did not go ahead, so Home can offer the way on.
#[derive(Debug, PartialEq)]
pub enum NotPublished {
    /// The repository has newer versions; take them first (or choose what to keep).
    Newer(u32),
    /// Nothing changed here.
    Nothing,
    /// Anything else, in words.
    Said(String),
}

impl NotPublished {
    /// For Home: `newer:N` and `nothing` it acts on; anything else it shows.
    pub fn words(&self) -> String {
        match self {
            Self::Newer(n) => format!("newer:{n}"),
            Self::Nothing => "nothing".into(),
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
        let mut add = vec!["add", "--all"];
        add.extend(NOT_THIS_COMPUTERS);
        git(Some(table), &add, Duration::from_secs(300))?;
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

/// Take the repository's version: what changed here is set aside (git keeps it, so it can be
/// got back by hand) and the table becomes the repository's newest. This computer's own files
/// stay. Home first makes a Duplicate when the author chose to keep their version too.
pub fn take_theirs(table: &Path) -> Result<u32, String> {
    let before = state(table);
    if let Some(problem) = before.problem {
        return Err(problem);
    }
    if !before.changed_here.is_empty() {
        let mut stash = who(table);
        stash.extend(
            ["stash", "push", "--quiet", "--include-untracked", "-m", "Set aside by MR Studio: Take the repository's version"]
                .map(str::to_string),
        );
        stash.extend(NOT_THIS_COMPUTERS.map(str::to_string));
        let stash: Vec<&str> = stash.iter().map(String::as_str).collect();
        git(Some(table), &stash, Duration::from_secs(120))?;
    }
    if before.ahead > 0 {
        git(Some(table), &["reset", "-q", "--keep", "@{u}"], Duration::from_secs(120))?;
        lfs_check(table)?;
    } else if before.behind.unwrap_or(0) > 0 {
        fast_forward(table)?;
    }
    Ok(before.behind.unwrap_or(0))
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

        let here = clone(remote.to_str().unwrap(), &dir.join("sites")).unwrap();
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

        assert!(clone(dir.join("nothing.git").to_str().unwrap(), &dir.join("sites")).is_err());
        assert!(plain("fatal: fetch-pack: invalid index-pack output").contains("Try again"));
        assert!(plain("error: RPC failed; curl 18 transfer closed\nfatal: early EOF").contains("cut off"));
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
        run(&dir, &["clone", "-q", "--bare", "work", "lindholmen.git"]);
        let remote = dir.join("lindholmen.git");
        let remote = remote.to_str().unwrap();
        // The author's computer and the studio computer.
        let author = clone(remote, &dir.join("author")).unwrap();
        let studio = clone(remote, &dir.join("studio")).unwrap();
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
}
