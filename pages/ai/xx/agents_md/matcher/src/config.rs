/*
 * config.json of the agents_md tool (../../config.json, described in ../../CONTEXT.md "config.json") seen by matcher.
 * Location: ${AGENTS_MD_MATCHER_DIR}/config.json (required), main.rs resolves the directory and passes the path.
 *
 *   AGENTS_MD_MATCHER_DIR="/abs/agents_md_data"   ->   /abs/agents_md_data/config.json
 *
 *   { "similarity_threshold_percentage": 77 }   // optional, needed by cmd "projects"
 *
 * 1. main.rs calls config::init() on start: any problem with the file stops the start with a clear message
 * 2. cmd "projects" (and others needing the threshold) call config::load() on every request: change of the file works without restart of the process
 *
 *   config::load() -> Ok(Config { similarity_threshold_percentage: Some(77) })
 *   config::load() -> Err("config AGENTS_MD_MATCHER_DIR/config.json=>/abs/config.json<: 'similarity_threshold_percentage' has to be an integer 0-100, got string")
 */

use std::fs;
use std::path::PathBuf;
use std::sync::OnceLock;

use crate::json::{self, Json, Kind};

// how the file is named in messages
const CONFIG_LABEL: &str = "AGENTS_MD_MATCHER_DIR/config.json";

// absolute path of the config file, set once by init()
static CONFIG_PATH: OnceLock<PathBuf> = OnceLock::new();

pub struct Config {
    // optional, required only by cmd "projects": snippet with similarity >= this is "matching" the md file
    pub similarity_threshold_percentage: Option<usize>,
}

// required integer 0-100 of the config
fn percent(data: &Json, key: &str, problems: &mut Vec<String>) -> usize {
    match data.get(key) {
        // 50 and 50.0 are both fine
        Some(Json::Number(n)) if n.as_f64().is_some_and(|n| n.fract() == 0.0 && (0.0..=100.0).contains(&n)) => {
            n.as_f64().unwrap_or(0.0) as usize
        }
        None => {
            problems.push(format!("'{}' is missing (integer 0-100 is required)", key));

            0
        }
        Some(other) => {
            problems.push(format!("'{}' has to be an integer 0-100, got {}", key, other.kind()));

            0
        }
    }
}

// reads and validates the file, all problems of its content are returned together
fn read(path: &PathBuf) -> Result<Config, String> {
    let prefix = format!("config {}=>{}<", CONFIG_LABEL, path.display());

    let content = fs::read_to_string(path).map_err(|e| format!("{}: can't be read ({})", prefix, e))?;

    let data = json::parse(&content).map_err(|e| format!("{}: is not a valid json ({})", prefix, e))?;

    if !matches!(data, Json::Object(_)) {
        return Err(format!("{}: has to be a json object, got {}", prefix, data.kind()));
    }

    let mut problems: Vec<String> = Vec::new();

    let config = Config {
        similarity_threshold_percentage: match data.get("similarity_threshold_percentage") {
            None => None,
            Some(_) => Some(percent(&data, "similarity_threshold_percentage", &mut problems)),
        },
    };

    if problems.is_empty() {
        Ok(config)
    } else {
        Err(format!("{}: {}", prefix, problems.join("; ")))
    }
}

/**
 * Called once on start with the absolute path of the file (${AGENTS_MD_MATCHER_DIR}/config.json, main.rs)
 * and checks the file. On any problem adds a message to `problems`.
 */
pub fn init(path: PathBuf, problems: &mut Vec<String>) {
    if let Err(message) = read(&path) {
        problems.push(message);
    }

    let _ = CONFIG_PATH.set(path);
}

// current content of the config file
pub fn load() -> Result<Config, String> {
    match CONFIG_PATH.get() {
        Some(path) => read(path),
        None => Err(format!("config {} was not initialised", CONFIG_LABEL)),
    }
}
