//! `mrstudio table`: read and edit a table's things from the command line (#1143). The edits are
//! the editor's own requests (docs/contracts/session.md, Editing), made by the same code
//! (`mrs_site::model::request`) and checked by the app's own rules before anything is written,
//! so an agent with a shell and the MCP server change a table the same way the editor does.

use std::io::Read;
use std::path::{Path, PathBuf};

use anyhow::Context;
use clap::Subcommand;
use mrs_site::model::edit::{self, At, Slot};
use mrs_site::model::request;
use mrs_site::{history, Site, SiteManifest};
use serde_json::{json, Value};

#[derive(Subcommand)]
pub enum TableCommand {
    /// The table's things: its data, layers and groups, each with where it sits, and Base, At
    /// rest, the controller's list and the labels.
    Show {
        site: PathBuf,
        /// Print it as JSON: `{ ok, name, data, layers, groups, base, at_rest, top, labels, problems, version }`.
        #[arg(long)]
        json: bool,
    },
    /// Make one or more of the editor's editing requests as one change: all of them or none.
    /// A request is `{ "method": "layer.update", "params": { … } }`; the methods and their
    /// parameters are in docs/contracts/session.md under Editing. Give them with --request, or as
    /// one request or a list of them on standard input. The result is checked by the app's own
    /// rules before it is written. Exits with status 1 when nothing was written.
    Edit {
        site: PathBuf,
        /// One request as JSON. May be given several times.
        #[arg(long)]
        request: Vec<String>,
        /// Check and answer, but write nothing.
        #[arg(long)]
        dry_run: bool,
        /// Who the table's history should say made the change: `mcp` for the MCP server.
        #[arg(long, default_value = "cli")]
        by: String,
        /// What the history should call the change, instead of the requests' own words.
        #[arg(long)]
        summary: Option<String>,
        /// Folder with the core layer packages, as for validate.
        #[arg(long)]
        layers: Option<PathBuf>,
        /// Print `{ ok, written, answers, summary, problems, version }`.
        #[arg(long)]
        json: bool,
    },
    /// The editing requests `edit` takes.
    Methods,
}

pub fn run(command: TableCommand) -> anyhow::Result<()> {
    match command {
        TableCommand::Show { site, json } => show(&site, json),
        TableCommand::Edit { site, request, dry_run, by, summary, layers, json } => {
            edit_table(&site, &request, dry_run, &by, summary.as_deref(), layers, json)
        }
        TableCommand::Methods => {
            println!("{}\n{}", request::METHODS.join("\n"), request::TABLE_SET);
            Ok(())
        }
    }
}

fn read_site_json(dir: &Path) -> anyhow::Result<String> {
    let path = dir.join("site.json");
    std::fs::read_to_string(&path).with_context(|| format!("reading {}", path.display()))
}

fn place_json(at: &At) -> Value {
    let list = match &at.slot {
        Slot::Top => "top",
        Slot::Base => "base",
        Slot::AtRest => "at_rest",
        Slot::Group(id) => id,
    };
    json!({ "in": list, "index": at.index })
}

/// The table's things as written, each layer and group with the places it sits in.
fn things(m: &SiteManifest) -> anyhow::Result<Value> {
    let mut out = serde_json::Map::new();
    for (key, value) in Site::model_keys(m).map_err(anyhow::Error::msg)? {
        let mut value = value.unwrap_or_else(|| if matches!(key, "data" | "layers" | "groups") { json!({}) } else { json!([]) });
        if matches!(key, "layers" | "groups") {
            for (id, item) in value.as_object_mut().into_iter().flatten() {
                item["places"] = edit::places(m, id).iter().map(place_json).collect();
            }
        }
        out.insert(key.to_string(), value);
    }
    Ok(Value::Object(out))
}

fn show(dir: &Path, as_json: bool) -> anyhow::Result<()> {
    let text = read_site_json(dir)?;
    let site = match Site::read_text(dir, &text) {
        Ok(site) => site,
        Err(e) if as_json => {
            println!("{}", json!({ "ok": false, "problems": [e.to_string()], "version": env!("CARGO_PKG_VERSION") }));
            std::process::exit(1);
        }
        Err(e) => return Err(e.into()),
    };
    let m = &site.manifest;
    let problems = site.problems();
    if as_json {
        let mut out = things(m)?;
        out["ok"] = json!(true);
        out["name"] = json!(m.name);
        out["problems"] = json!(problems);
        out["version"] = json!(env!("CARGO_PKG_VERSION"));
        println!("{out}");
        return Ok(());
    }
    let name = |id: &str| -> String {
        let card = m.layers.get(id).map(|l| &l.card).or_else(|| m.groups.get(id).map(|g| &g.card));
        card.and_then(|c| c.name.clone()).unwrap_or_else(|| id.to_string())
    };
    println!("{}", m.name);
    let list = |title: &str, refs: Vec<&str>| {
        if !refs.is_empty() {
            println!("\n{title}");
            for r in refs {
                let kind = m.groups.get(r).map(|g| format!(" ({:?})", g.kind).to_lowercase()).unwrap_or_default();
                let named = name(r);
                let named = if named == r { String::new() } else { format!("  {named}") };
                println!("  {r}{kind}{named}");
            }
        }
    };
    list("Controller's list", m.top.iter().map(|t| t.r#ref.as_str()).collect());
    list("At rest", m.at_rest.iter().map(|x| x.r#ref.as_str()).collect());
    list("Base", m.base.iter().map(|x| x.r#ref.as_str()).collect());
    for (id, group) in &m.groups {
        list(&format!("In {id}"), group.members.iter().map(|x| x.r#ref.as_str()).collect());
    }
    let nowhere: Vec<&str> =
        m.layers.keys().chain(m.groups.keys()).map(String::as_str).filter(|id| edit::places(m, id).is_empty()).collect();
    list("In the library only", nowhere);
    if !m.data.is_empty() {
        println!("\nData\n  {}", m.data.keys().cloned().collect::<Vec<_>>().join(", "));
    }
    for problem in problems {
        println!("\nProblem: {problem}");
    }
    Ok(())
}

/// The requests of `--request` and standard input, in order.
fn requests(given: &[String]) -> anyhow::Result<Vec<(String, Value)>> {
    let mut values: Vec<Value> = Vec::new();
    for text in given {
        values.push(serde_json::from_str(text).with_context(|| format!("--request is not JSON: {text}"))?);
    }
    if values.is_empty() {
        let mut text = String::new();
        std::io::stdin().read_to_string(&mut text).context("reading the requests from standard input")?;
        match serde_json::from_str(&text).context("standard input is not JSON")? {
            Value::Array(list) => values = list,
            one => values.push(one),
        }
    }
    values
        .into_iter()
        .map(|v| {
            let method = v["method"].as_str().with_context(|| format!("a request needs a method: {v}"))?.to_string();
            Ok((method, v.get("params").cloned().unwrap_or_else(|| json!({}))))
        })
        .collect()
}

fn edit_table(
    dir: &Path,
    given: &[String],
    dry_run: bool,
    by: &str,
    summary: Option<&str>,
    layers: Option<PathBuf>,
    as_json: bool,
) -> anyhow::Result<()> {
    let version = env!("CARGO_PKG_VERSION");
    let refuse = |problems: Vec<String>| -> ! {
        if as_json {
            println!("{}", json!({ "ok": false, "written": false, "problems": problems, "version": version }));
        } else {
            println!("Nothing was written:\n  {}", problems.join("\n  "));
        }
        std::process::exit(1)
    };
    let requests = match requests(given) {
        Ok(requests) => requests,
        Err(e) => refuse(vec![format!("{e:#}")]),
    };
    let before = read_site_json(dir)?;
    let had: Vec<String> = Site::read_text(dir, &before).map(|site| crate::layer_id_problems(&site, layers.clone()).0).unwrap_or_default();
    let done = match request::run(dir, &before, &requests) {
        Ok(done) => done,
        Err(problems) => refuse(problems),
    };
    if let Some(text) = &done.text {
        // A layer package this app does not have: the app would leave the layer out without a word.
        let unknown: Vec<String> = Site::read_text(dir, text)
            .map(|site| crate::layer_id_problems(&site, layers).0)
            .unwrap_or_default()
            .into_iter()
            .filter(|p| !had.contains(p))
            .collect();
        if !unknown.is_empty() {
            refuse(unknown);
        }
    }
    let words = summary.map(str::to_string).unwrap_or_else(|| done.summaries.join("; "));
    let written = match &done.text {
        Some(text) if !dry_run => {
            // The table may have been saved by the app or someone else since it was read.
            if read_site_json(dir)? != before {
                refuse(vec![
                    "site.json was changed by MR Studio or someone else while this change was being worked out. Make the change again."
                        .into(),
                ]);
            }
            history::leave_note(dir, by, &words);
            let path = dir.join("site.json");
            mrs_site::files::replace(&path, text).with_context(|| format!("writing {}", path.display()))?;
            true
        }
        _ => false,
    };
    if as_json {
        let answers: Vec<Value> = requests
            .iter()
            .zip(done.answers.iter().zip(&done.summaries))
            .map(|((method, _), (answer, summary))| {
                let mut out = answer.clone();
                out["method"] = json!(method);
                out["summary"] = json!(summary);
                if let Some(id) = answer["id"].as_str() {
                    let site = done.text.as_deref().and_then(|text| Site::read_text(dir, text).ok());
                    if let Some(site) = site {
                        out["places"] = edit::places(&site.manifest, id).iter().map(place_json).collect();
                    }
                }
                out
            })
            .collect();
        let mut out = json!({ "ok": true, "written": written, "changed": done.text.is_some(), "answers": answers, "summary": words, "problems": [], "version": version });
        // A dry run shows the table as it would be written, for a caller with checks of its own.
        if let (true, Some(text)) = (dry_run, done.text.as_deref()) {
            out["site"] = serde_json::from_str(text).unwrap_or(Value::Null);
        }
        println!("{out}");
    } else {
        for summary in &done.summaries {
            println!("{summary}");
        }
        match (&done.text, dry_run) {
            (None, _) => println!("Nothing changed."),
            (Some(_), true) => println!("Checked; nothing was written (--dry-run)."),
            (Some(_), false) => println!("Saved {}.", dir.join("site.json").display()),
        }
    }
    Ok(())
}
