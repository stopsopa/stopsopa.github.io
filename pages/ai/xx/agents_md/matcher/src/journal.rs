/*
 * Journal of saves of snippets which update md files of projects (cmd "update" with "propagate": true, crud.rs):
 * a save delivered twice is executed once. Full description: ../../CHANGE_SNIPPET_CONTENT.md "Journal".
 *
 * Why: the client of matcher sends a request again when no complete answer came (the process died after doing
 * the work, before answering - MATCHER.md "WARNING"). The second delivery comes to a NEW process, which would see
 * the snippet already saved, nothing to update and would answer without the report. So what was started / done
 * is kept on the disk: [AGENTS_MD_MATCHER_DIR]/reports/journal.json, a json array, the newest entry last:
 *
 *   [
 *     { "md5": "9e107d9d372bb6826bd81d3542a419d6", "snippet": "css/nesting.md", "started": "2026-12-13 10:15:02",
 *       "started_ts": 1797156902, "report_dir": "2026-12-13_10-15-02_css__nesting", "done": true,
 *       "answer": "\"meta\":{...},\"body\":\"...\",\"report\":\"...\",\"md_files\":[...]" }
 *   ]
 *
 *   md5        - key: md5 of the content which is about to be saved (journal::key() of the parts of the request)
 *   report_dir - name of the directory of the report, decided once at the start. null: nothing to update
 *   done       - false: written at the very beginning of the run. true: the run finished, "answer" has the
 *                fields of its answer - returned as they are to a repeated delivery
 *
 *   let key = journal::key(&["css/nesting.md", "", "description", "css, node", "body"]);
 *
 *   journal::newest(&reports_dir, "css/nesting.md")   -> Some(Entry { md5, report_dir, done, answer }) / None
 *   journal::start(&reports_dir, &key, "css/nesting.md", Some("2026-12-13_10-15-02_css__nesting"), "2026-12-13 10:15:02")
 *   journal::finish(&reports_dir, &key, "css/nesting.md", "\"meta\":...")
 *
 * Only the newest entry of a snippet counts (newest()): the key is the content, so change A -> B, back to A and
 * A -> B again is a third save with the key of the first one - it must not be answered from the journal.
 * Cleaning: start() removes entries started more than an hour ago, nothing else removes them.
 * The dry run never reads and never writes the journal.
 */

use std::fs;
use std::path::{Path, PathBuf};
use std::process;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::json::{self, Json};

const FILE: &str = "journal.json";

// entries started longer ago are removed by start()
const MAX_AGE_SEC: u64 = 60 * 60;

pub struct Entry {
    pub md5: String,
    pub report_dir: Option<String>,
    pub done: bool,
    pub answer: Option<String>,
}

// md5 (hex) of the parts of a request, joined with a character which can't be in any of them
pub fn key(parts: &[&str]) -> String {
    format!("{:x}", md5::compute(parts.join("\u{0}").as_bytes()))
}

fn now_ts() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn file(dir: &Path) -> PathBuf {
    dir.join(FILE)
}

// all entries. No file / not a json array: empty journal
fn load(dir: &Path) -> Vec<Json> {
    match fs::read_to_string(file(dir)).ok().and_then(|content| json::parse(&content).ok()) {
        Some(Json::Array(entries)) => entries,
        _ => Vec::new(),
    }
}

// written as a whole: temporary file + rename, so a crash never leaves half of a journal
fn save(dir: &Path, entries: Vec<Json>) -> Result<(), String> {
    let target = file(dir);

    let tmp = dir.join(format!(".{}.{}.tmp", FILE, process::id()));

    let content = format!("{}\n", json::pretty(&Json::Array(entries)));

    fs::write(&tmp, content)
        .and_then(|_| fs::rename(&tmp, &target))
        .map_err(|e| {
            let _ = fs::remove_file(&tmp);

            format!("journal can't be written: {} ({})", target.display(), e)
        })
}

fn is_entry(entry: &Json, md5: &str, snippet: &str) -> bool {
    entry.get("md5").and_then(|v| v.as_str()) == Some(md5) && entry.get("snippet").and_then(|v| v.as_str()) == Some(snippet)
}

// the newest entry of the snippet (path as it was in "file" of the request), None when there is none
pub fn newest(dir: &Path, snippet: &str) -> Option<Entry> {
    let entries = load(dir);

    let entry = entries
        .iter()
        .rev()
        .find(|entry| entry.get("snippet").and_then(|v| v.as_str()) == Some(snippet))?;

    Some(Entry {
        md5: entry.get("md5").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        report_dir: entry.get("report_dir").and_then(|v| v.as_str()).map(|s| s.to_string()),
        done: entry.get("done").and_then(|v| v.as_bool()).unwrap_or(false),
        answer: entry.get("answer").and_then(|v| v.as_str()).map(|s| s.to_string()),
    })
}

/**
 * Beginning of a real run: entries older than an hour are removed, then the entry of this run is added at the
 * end with "done": false. An entry of the same run which is already there (the run is repeated after a crash)
 * is replaced.
 */
pub fn start(dir: &Path, md5: &str, snippet: &str, report_dir: Option<&str>, started: &str) -> Result<(), String> {
    let now = now_ts();

    let mut entries = load(dir);

    entries.retain(|entry| {
        let started_ts = entry.get("started_ts").and_then(|v| v.as_u64()).unwrap_or(0);

        now.saturating_sub(started_ts) <= MAX_AGE_SEC && !is_entry(entry, md5, snippet)
    });

    entries.push(json::json!({
        "md5": md5,
        "snippet": snippet,
        "started": started,
        "started_ts": now,
        "report_dir": report_dir,
        "done": false,
        "answer": null,
    }));

    save(dir, entries)
}

// end of a real run: its entry gets "done": true and the fields of the answer
pub fn finish(dir: &Path, md5: &str, snippet: &str, answer: &str) -> Result<(), String> {
    let mut entries = load(dir);

    if let Some(entry) = entries.iter_mut().rev().find(|entry| is_entry(entry, md5, snippet)) {
        entry["done"] = Json::Bool(true);
        entry["answer"] = Json::from(answer);
    }

    save(dir, entries)
}
