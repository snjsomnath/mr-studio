//! Analyses (docs/authoring-model.md, "KnownKind data and analyses"): calculations the engine or a
//! layer runs on known data, with settings such as the date, the wind direction or the rain. Each
//! declares the known data it needs, and the known data it uses when the table has it. The editor,
//! the readiness check, the host and the MCP server all read this one list.

use std::sync::OnceLock;

use serde::{Deserialize, Serialize};

use super::known::{KnownKind, Needs, Unmet};
use crate::Site;

/// One kind of analysis, as `analyses.json` declares it.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AnalysisDef {
    /// `sunlight`, `wind`, `stormwater`, `coolpaths`, `isovist`: its word in site.json and layer.json.
    pub kind: String,
    pub name: String,
    /// The question it answers, for New layer's "from a question".
    pub question: String,
    /// KnownKind data it cannot run without, with the columns each must have.
    pub needs: Needs,
    /// KnownKind data it reads when the table has it, and does without otherwise.
    #[serde(default)]
    pub uses: Vec<KnownKind>,
    /// The engine kernel that runs it, when it runs in the engine.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kernel: Option<String>,
    /// The settings that make its result, by its package's control ids (Sunlight's `mode` and
    /// `date`). They are kept on the computed data (`data.<id>.analysis.settings`), never on a layer.
    #[serde(default)]
    pub settings: Vec<String>,
}

#[derive(Deserialize)]
struct File {
    analyses: Vec<AnalysisDef>,
}

/// Every analysis this app can run, from `analyses.json` (one list for Rust, the host and the MCP server).
pub fn all() -> &'static [AnalysisDef] {
    static ALL: OnceLock<Vec<AnalysisDef>> = OnceLock::new();
    ALL.get_or_init(|| {
        let file: File = serde_json::from_str(include_str!("../../analyses.json")).expect("analyses.json is valid");
        file.analyses
    })
}

/// The analysis of a kind.
pub fn get(kind: &str) -> Option<&'static AnalysisDef> {
    all().iter().find(|a| a.kind == kind)
}

/// An analysis as one table sees it: whether it can run, and what it lacks.
#[derive(Debug, Clone, Serialize)]
pub struct Readiness {
    #[serde(flatten)]
    pub analysis: &'static AnalysisDef,
    pub ready: bool,
    pub unmet: Vec<Unmet>,
}

impl Site {
    /// Every analysis with what this table lacks for it (`GET /api/analyses`).
    pub fn analyses(&self) -> Vec<Readiness> {
        all()
            .iter()
            .map(|analysis| {
                let unmet = self.unmet(&analysis.needs);
                Readiness { ready: unmet.is_empty(), unmet, analysis }
            })
            .collect()
    }
}

/// The analyses that read a kind of known data, needed or used: they run again when it changes.
pub fn reading(known: KnownKind) -> Vec<&'static str> {
    all().iter().filter(|a| a.needs.contains_key(&known) || a.uses.contains(&known)).map(|a| a.name.as_str()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kinds_are_unique_and_found() {
        let all = all();
        for a in all {
            assert_eq!(all.iter().filter(|b| b.kind == a.kind).count(), 1, "{} twice", a.kind);
            assert!(get(&a.kind).is_some());
            for (known, columns) in &a.needs {
                for c in columns {
                    assert!(known.columns().iter().any(|(id, _)| id == c), "{}: {} have no column {c}", a.kind, known.id());
                }
            }
            assert!(!a.needs.is_empty(), "{} needs known data", a.kind);
        }
        assert!(reading(KnownKind::Buildings).contains(&"Sunlight"));
        assert!(reading(KnownKind::Walkways).contains(&"Cool paths"));
        assert!(!reading(KnownKind::Walkways).contains(&"Wind"));
    }
}
