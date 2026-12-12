//! Every command the app registers must also be named in `build.rs` and allowed by a
//! capability file. Tauri refuses a command that is missing from either with "Command …
//! not allowed by ACL", which is how Home's Open a table file broke in 0.54.0: `import_table`
//! was in `generate_handler!` but not in the build manifest.

const MAIN: &str = include_str!("main.rs");
const BUILD: &str = include_str!("../build.rs");
const CAPABILITIES: [&str; 5] = [
    include_str!("../capabilities/default.json"),
    include_str!("../capabilities/editor.json"),
    include_str!("../capabilities/operator.json"),
    include_str!("../capabilities/sources.json"),
    include_str!("../capabilities/about.json"),
];

/// The command names inside `tauri::generate_handler![…]` in main.rs, without their module
/// (`operator_mode::open_operator` is the command `open_operator`).
fn handlers() -> Vec<&'static str> {
    let start = MAIN.find("generate_handler![").expect("main.rs registers its commands") + "generate_handler![".len();
    let end = start + MAIN[start..].find(']').expect("the handler list ends");
    let names: Vec<_> = MAIN[start..end]
        .split(',')
        .map(|path| path.trim().rsplit("::").next().unwrap_or_default())
        .filter(|name| !name.is_empty())
        .collect();
    assert!(names.len() > 40, "found only {} commands; has the handler list changed shape?", names.len());
    names
}

#[test]
fn every_command_is_in_the_build_manifest() {
    let missing: Vec<_> = handlers().into_iter().filter(|name| !BUILD.contains(&format!("\"{name}\""))).collect();
    assert!(missing.is_empty(), "add these to the command list in build.rs: {missing:?}");
}

#[test]
fn every_command_is_allowed_somewhere() {
    let missing: Vec<_> = handlers()
        .into_iter()
        .filter(|name| {
            let permission = format!("\"allow-{}\"", name.replace('_', "-"));
            !CAPABILITIES.iter().any(|file| file.contains(&permission))
        })
        .collect();
    assert!(missing.is_empty(), "allow these in a capabilities/*.json file: {missing:?}");
}

/// Commands that may run on the main thread: each is quick and touches no disk, display list
/// or dialog. Everything else is `async` or `#[tauri::command(async)]`.
const ON_MAIN_THREAD: [&str; 6] = [
    "about_info",       // the version and system name, from memory
    "file_action",      // hands the action to run_file_action, which leaves the event loop itself
    "job_finished",     // shows a notification
    "open_link",        // hands a link to the browser
    "quit",             // exits
    "take_opened_file", // takes a path out of a lock
];

/// A plain `#[tauri::command] fn` runs on the main thread, which also delivers mouse events to
/// every window: while it works no window takes a pointer move. Settings › Colour sent one per
/// slider step, each listing the monitors and writing colour.json, so the sliders would not
/// drag (#1139). And a blocking dialog there can hang the app (`licence_add`).
#[test]
fn commands_leave_the_main_thread() {
    fn walk(dir: &std::path::Path, out: &mut Vec<(String, String)>) {
        for entry in std::fs::read_dir(dir).expect("src is readable").flatten() {
            let path = entry.path();
            if path.is_dir() {
                walk(&path, out);
            } else if path.extension().is_some_and(|e| e == "rs") {
                let text = std::fs::read_to_string(&path).expect("a source file is readable");
                let lines: Vec<&str> = text.lines().collect();
                for (i, line) in lines.iter().enumerate() {
                    if line.trim() != "#[tauri::command]" {
                        continue;
                    }
                    let Some(next) = lines.get(i + 1).map(|l| l.trim()) else { continue };
                    let plain = next.strip_prefix("pub(crate) ").unwrap_or(next).strip_prefix("fn ");
                    if let Some(rest) = plain {
                        let name = rest.split(['(', '<']).next().unwrap_or_default().to_string();
                        out.push((name, path.display().to_string()));
                    }
                }
            }
        }
    }
    let mut plain = Vec::new();
    walk(&std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src"), &mut plain);
    let offending: Vec<_> = plain.iter().filter(|(name, _)| !ON_MAIN_THREAD.contains(&name.as_str())).collect();
    assert!(
        offending.is_empty(),
        "these commands run on the main thread and freeze every window while they work; \
         make them `async` or `#[tauri::command(async)]`, or add a quick one to ON_MAIN_THREAD: {offending:?}"
    );
    assert!(plain.len() == ON_MAIN_THREAD.len(), "a command in ON_MAIN_THREAD is gone or async now; take it off the list: {plain:?}");
}
