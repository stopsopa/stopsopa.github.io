/*
 * config.json of the agents_md tool (../../config.json, described in ../../CONTEXT.md "config.json") seen by matcher.
 * Location: env var AGENTS_MD_MATCHER_CONFIG (required). Relative path is resolved against the current working
 * directory of the process, so the process has to be started in the root of the project
 * (express and request.sh do that).
 *
 *   AGENTS_MD_MATCHER_CONFIG="pages/ai/xx/agents_md/config.json"
 *
 *   { "min_section_coverage": 50, "similarity_threshold_percentage": 77 }   // the second one optional, needed by cmd "projects"
 *
 * 1. main.rs calls config::init() on start: any problem with the file stops the start with a clear message
 * 2. cmd "match" calls config::load() on every request: change of the file works without restart of the process
 *
 *   config::load() -> Ok(Config { min_section_coverage: 50, similarity_threshold_percentage: Some(77) })
 *   config::load() -> Err("config AGENTS_MD_MATCHER_CONFIG=>/abs/config.json<: 'min_section_coverage' is missing (integer 0-100 is required)")
 */

use std::env;
use std::fs;
use std::path::PathBuf;
use std::sync::OnceLock;

use crate::json::{self, Json, Kind};

pub const CONFIG_ENV: &str = "AGENTS_MD_MATCHER_CONFIG";

// absolute path of the config file, set once by init()
static CONFIG_PATH: OnceLock<PathBuf> = OnceLock::new();

pub struct Config {
    // default of "min_section_coverage" of cmd "match", see MATCHER.md "Which chunks the match belongs to"
    pub min_section_coverage: usize,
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
    let prefix = format!("config {}=>{}<", CONFIG_ENV, path.display());

    let content = fs::read_to_string(path).map_err(|e| format!("{}: can't be read ({})", prefix, e))?;

    let data = json::parse(&content).map_err(|e| format!("{}: is not a valid json ({})", prefix, e))?;

    if !matches!(data, Json::Object(_)) {
        return Err(format!("{}: has to be a json object, got {}", prefix, data.kind()));
    }

    let mut problems: Vec<String> = Vec::new();

    let config = Config {
        min_section_coverage: percent(&data, "min_section_coverage", &mut problems),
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
 * Called once on start: reads AGENTS_MD_MATCHER_CONFIG, resolves relative path against the current working
 * directory and checks the file. On any problem adds a message to `problems`.
 */
pub fn init(problems: &mut Vec<String>) {
    let value = match env::var(CONFIG_ENV).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty()) {
        Some(value) => value,
        None => {
            problems.push(format!(
                "env var {} is not set (path to config.json of agents_md, relative to the root of the project)",
                CONFIG_ENV
            ));
            return;
        }
    };

    let mut path = PathBuf::from(&value);

    if path.is_relative() {
        match env::current_dir() {
            Ok(cwd) => path = cwd.join(path),
            Err(e) => {
                problems.push(format!("{}=>{}< can't be resolved, no current working directory ({})", CONFIG_ENV, value, e));
                return;
            }
        }
    }

    if let Err(message) = read(&path) {
        problems.push(message);
    }

    let _ = CONFIG_PATH.set(path);
}

// current content of the config file
pub fn load() -> Result<Config, String> {
    match CONFIG_PATH.get() {
        Some(path) => read(path),
        None => Err(format!("config {} was not initialised", CONFIG_ENV)),
    }
}
