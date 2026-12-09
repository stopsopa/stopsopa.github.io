/*
 * matcher - checks which snippets (files) are present in a given *.md file (AGENTS.md, CLAUDE.md ...),
 * how similar the found text is and where it is. Full spec: MATCHER.md, algorithms: ../TOOLS.md
 *
 * Only reports, never modifies any file.
 *
 * Calling (env var AGENTS_MD_SNIPPETS_DIR is required - directory with snippets):
 *
 *   find snippets -type f -name '*.md' | AGENTS_MD_SNIPPETS_DIR=snippets matcher path/to/AGENTS.md
 *   cat list.txt | AGENTS_MD_SNIPPETS_DIR=/abs/snippets matcher --min-similarity 70 --min-section-coverage 30 path/to/AGENTS.md
 *
 * Paths on stdin can be in any form (relative to cwd, with "..", absolute, through symlinks), in the output
 * "snippet" is always the path relative to AGENTS_MD_SNIPPETS_DIR:
 *
 *   AGENTS_MD_SNIPPETS_DIR=/abs/snippets, cwd /abs/other, stdin "../snippets/typescript/tsconfig.md"
 *     -> "snippet": "typescript/tsconfig.md"
 *   stdin "/abs/snippets/typescript/tsconfig.md" -> "snippet": "typescript/tsconfig.md"
 *   stdin "/abs/elsewhere/x.md"                  -> error: snippet outside of AGENTS_MD_SNIPPETS_DIR
 *
 * Steps:
 *   1. parse arguments, read the md file and all snippets listed on stdin into memory,
 *      normalise paths of snippets to paths relative to AGENTS_MD_SNIPPETS_DIR
 *   2. any problem (missing / empty file, wrong option, env var missing, snippet outside of the snippets dir)
 *      -> all problems on stderr, exit 1, nothing on stdout
 *   3. for every snippet: cut its metadata section (everything up to the first "---" line),
 *      then for the rest (body): exact substring check, otherwise Sellers on lines
 *   4. find chunks of the md file the match belongs to
 *   5. print one line of json to stdout, exit 0
 *
 * Two more modes, both read the same list of snippets from stdin, no md file (MATCHER.md "Search", "Tags"):
 *
 *   find snippets -type f -name '*.md' | AGENTS_MD_SNIPPETS_DIR=snippets matcher --search query.json
 *   find snippets -type f -name '*.md' | AGENTS_MD_SNIPPETS_DIR=snippets matcher --search <(echo '{"tags":["css"]}')
 *     -> {"list":[...snippets ranked against the query, see search.rs...],"tags":[...]}
 *
 *   find snippets -type f -name '*.md' | AGENTS_MD_SNIPPETS_DIR=snippets matcher --tags
 *     -> {"tags":[...]}
 *
 * Every mode prints "tags": distinct, sorted tags of all snippets given on stdin
 * ("tags" of the metadata section, which is parsed as yaml).
 */

mod json;
mod search;

use std::collections::BTreeSet;

use std::env;
use std::fs;
use std::io::{self, IsTerminal, Read};
use std::path::{Path, PathBuf};
use std::process;

use yaml_rust2::{Yaml, YamlLoader};

// env var with the directory of snippets, "snippet" in the output is relative to it
const SNIPPETS_DIR_ENV: &str = "AGENTS_MD_SNIPPETS_DIR";

/**
 * Two lines which differ more than this (levenshtein / length of the longer line) are not
 * "the same line after edit" anymore, they are just different lines: replacing one with another costs
 * full 1, the same as removing a line. Without it Sellers happily "replaces" a missing line of the snippet
 * with any unrelated neighbour line of the md file and the found range grows by lines which don't belong to it.
 */
const LINE_SAME_LIMIT: f64 = 0.5;

// tolerance for comparing sums of f64 costs
const EPSILON: f64 = 1e-9;

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() < EPSILON
}

/**
 * Reads whole file into memory. On any problem adds a message to `problems` and returns None.
 * `kind` is the label used in messages: "md file" or "snippet".
 */
fn read_file(kind: &str, path: &str, problems: &mut Vec<String>) -> Option<String> {
    let p = Path::new(path);

    if !p.exists() {
        problems.push(format!("{} doesn't exist: {}", kind, path));
        return None;
    }

    if !p.is_file() {
        problems.push(format!("{} is not a file: {}", kind, path));
        return None;
    }

    match fs::read_to_string(p) {
        Ok(content) => {
            if content.trim().is_empty() {
                problems.push(format!("{} is empty: {}", kind, path));
                None
            } else {
                Some(content)
            }
        }
        Err(e) => {
            problems.push(format!("{} can't be read: {} ({})", kind, path, e));
            None
        }
    }
}

/**
 * Reads AGENTS_MD_SNIPPETS_DIR and returns its canonical path (absolute, symlinks resolved).
 * Relative value is resolved against the current working directory.
 * On any problem adds a message to `problems` and returns None.
 */
fn snippets_dir(problems: &mut Vec<String>) -> Option<PathBuf> {
    let value = env::var(SNIPPETS_DIR_ENV).unwrap_or_default();

    if value.trim().is_empty() {
        problems.push(format!(
            "env var {} is not set (directory with snippets, paths in the output are relative to it)",
            SNIPPETS_DIR_ENV
        ));
        return None;
    }

    match fs::canonicalize(&value) {
        Ok(dir) if dir.is_dir() => Some(dir),
        Ok(_) => {
            problems.push(format!("{} is not a directory: >{}<", SNIPPETS_DIR_ENV, value));
            None
        }
        Err(e) => {
            problems.push(format!("{} doesn't exist: >{}< ({})", SNIPPETS_DIR_ENV, value, e));
            None
        }
    }
}

/**
 * Normalises path of a snippet (any form: relative to cwd, with "..", absolute, through symlinks)
 * to the path relative to `dir` (canonical snippets dir). Separator is always "/".
 * Err when the snippet is not inside `dir`.
 */
fn relative_to_snippets_dir(dir: &Path, path: &str) -> Result<String, String> {
    let real = fs::canonicalize(path).map_err(|e| format!("snippet can't be resolved: {} ({})", path, e))?;

    match real.strip_prefix(dir) {
        Ok(rel) if !rel.as_os_str().is_empty() => Ok(rel
            .components()
            .map(|c| c.as_os_str().to_string_lossy().into_owned())
            .collect::<Vec<String>>()
            .join("/")),
        _ => Err(format!(
            "snippet is outside of {} ({}): {}",
            SNIPPETS_DIR_ENV,
            dir.display(),
            path
        )),
    }
}

// what matcher reads from the metadata section of a snippet, see snippet_meta()
pub struct Meta {
    description: Option<String>,
    created: Option<String>,
    // lowercase, distinct, in the order of the file
    tags: Vec<String>,
}

// one snippet from stdin, validated and loaded into memory
pub struct Snippet {
    // relative to AGENTS_MD_SNIPPETS_DIR, separator "/"
    path: String,
    content: String,
    meta: Meta,
}

// what to do, decided by arguments
enum Mode {
    // default: find snippets in the md file (the only positional argument)
    Match,
    // --search <file with json of the query>
    Search,
    // --tags
    Tags,
}

// separator of the metadata section: line with only 3 or more dashes (whitespace around is ignored)
fn is_separator(line: &str) -> bool {
    let trimmed = line.trim();

    trimmed.len() >= 3 && trimmed.chars().all(|c| c == '-')
}

/**
 * Cuts the metadata section from the top of a snippet and returns lines of the body
 * (without empty lines at the beginning and at the end). Content of the metadata is not important here,
 * but it has to be there. Both forms are fine:
 *
 *   ---                       description: ...
 *   description: ...          created: ...
 *   created: ...              ---
 *   ---                       body
 *   body
 *
 * Rules:
 *   - "---" is the opening one only when there is nothing except whitespace before it
 *   - metadata has to have some text, and ends with the first "---" after that text
 *   - only that first closing "---" counts, next ones are part of the body
 *
 * Err = message for the list of problems (without the path).
 */
fn snippet_body(content: &str) -> Result<Vec<&str>, &'static str> {
    let no_metadata = "has no metadata section (some text and then a line of 3 or more dashes is required before the body)";

    let lines: Vec<&str> = content.lines().collect();

    let first = match lines.iter().position(|l| !l.trim().is_empty()) {
        Some(index) => index,
        None => return Err("is empty"),
    };

    let metadata_start = if is_separator(lines[first]) { first + 1 } else { first };

    let mut closing: Option<usize> = None;
    let mut has_text = false;

    for index in metadata_start..lines.len() {
        if is_separator(lines[index]) {
            closing = Some(index);
            break;
        }

        if !lines[index].trim().is_empty() {
            has_text = true;
        }
    }

    let closing = match closing {
        Some(index) => index,
        None => return Err(no_metadata),
    };

    if !has_text {
        return Err(no_metadata);
    }

    let mut body: Vec<&str> = lines[closing + 1..].to_vec();

    // empty lines at the beginning and at the end of the body don't matter
    while body.first().map_or(false, |l| l.trim().is_empty()) {
        body.remove(0);
    }

    while body.last().map_or(false, |l| l.trim().is_empty()) {
        body.pop();
    }

    if body.is_empty() {
        return Err("has no body after the metadata section");
    }

    Ok(body)
}

// scalar of yaml as text: also numbers and booleans ("description: 2025" is still a description)
fn yaml_scalar(value: &Yaml) -> Option<String> {
    match value {
        Yaml::String(s) | Yaml::Real(s) => Some(s.trim().to_string()),
        Yaml::Integer(i) => Some(i.to_string()),
        Yaml::Boolean(b) => Some(b.to_string()),
        _ => None,
    }
}

/**
 * Parses the metadata section as regular yaml (yaml-rust2, YAML 1.2) and reads from its top level mapping:
 *
 *   ---
 *   description: Some description      -> description: Some("Some description")
 *   created: 2025-06-10 12:50:40       -> created: Some("2025-06-10 12:50:40")
 *   tags:                              -> tags: ["ts", "node.js"]
 *     - ts
 *     - Node.js
 *   ---
 *
 * Tags - all forms give the same: a sequence (block as above or flow: tags: [ts, node.js])
 * or one string with tags separated by "," (tags: ts, node.js). Lowercase, distinct, in the order of the file.
 * "descripton" (typo present in some snippets) is accepted as "description", "tag" as "tags".
 *
 * Metadata which is valid yaml but not a mapping (just some text) gives empty Meta - matching doesn't need more.
 * Err = message of the yaml parser (with line and column inside of the metadata section).
 * Has to be called for a snippet validated with snippet_body().
 */
fn snippet_meta(content: &str) -> Result<Meta, String> {
    let mut meta = Meta {
        description: None,
        created: None,
        tags: Vec::new(),
    };

    let lines: Vec<&str> = content.lines().collect();

    let first = lines.iter().position(|l| !l.trim().is_empty()).unwrap_or(0);

    let start = if lines.get(first).map_or(false, |l| is_separator(l)) { first + 1 } else { first };

    // text between the separators
    let text = lines
        .iter()
        .skip(start)
        .take_while(|l| !is_separator(l))
        .copied()
        .collect::<Vec<&str>>()
        .join("\n");

    let docs = YamlLoader::load_from_str(&text).map_err(|e| e.to_string())?;

    let hash = match docs.first() {
        Some(Yaml::Hash(hash)) => hash,
        _ => return Ok(meta),
    };

    let get = |key: &str| hash.get(&Yaml::String(key.to_string()));

    meta.description = get("description").or_else(|| get("descripton")).and_then(yaml_scalar);

    meta.created = get("created").and_then(yaml_scalar);

    // one tag as written in the file -> trimmed, lowercase. Empty and repeated ones are skipped
    let mut add_tag = |raw: &str| {
        let tag = raw.trim().to_lowercase();

        if !tag.is_empty() && !meta.tags.contains(&tag) {
            meta.tags.push(tag);
        }
    };

    match get("tags").or_else(|| get("tag")) {
        Some(Yaml::Array(items)) => {
            for item in items {
                if let Some(tag) = yaml_scalar(item) {
                    add_tag(&tag);
                }
            }
        }
        Some(other) => {
            if let Some(list) = yaml_scalar(other) {
                for tag in list.split(',') {
                    add_tag(tag);
                }
            }
        }
        None => {}
    }

    Ok(meta)
}

// classic levenshtein distance between two lines (two rows of the matrix in memory)
fn levenshtein(a: &[char], b: &[char]) -> usize {
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    let mut cur: Vec<usize> = vec![0; b.len() + 1];

    for i in 1..=a.len() {
        cur[0] = i;

        for j in 1..=b.len() {
            let replace = prev[j - 1] + if a[i - 1] == b[j - 1] { 0 } else { 1 };
            let delete = prev[j] + 1;
            let insert = cur[j - 1] + 1;

            cur[j] = replace.min(delete).min(insert);
        }

        std::mem::swap(&mut prev, &mut cur);
    }

    prev[b.len()]
}

/**
 * Cost of replacing line `a` with line `b`:
 *   0        - the same line
 *   0 .. 0.5 - similar lines: levenshtein / length of the longer one
 *   1        - different lines (see LINE_SAME_LIMIT)
 */
fn line_cost(a: &[char], b: &[char]) -> f64 {
    if a == b {
        return 0.0;
    }

    let longer = a.len().max(b.len());
    let shorter = a.len().min(b.len());

    // cheap exit: difference of lengths alone is already over the limit, no need to run levenshtein
    if (longer - shorter) as f64 / longer as f64 > LINE_SAME_LIMIT {
        return 1.0;
    }

    let ratio = levenshtein(a, b) as f64 / longer as f64;

    if ratio > LINE_SAME_LIMIT {
        1.0
    } else {
        ratio
    }
}

/**
 * Finds the snippet in the md file.
 * Returns (similarity 0-100, range of the match as 1-based inclusive line numbers of the md file).
 * Range is None when nothing of the snippet was matched to any line.
 *
 *   snippet_lines - lines of the snippet, without empty lines at the beginning and at the end
 *   md_joined     - lines of the md file joined with "\n" (for the exact check)
 *   md_chars      - lines of the md file with trailing whitespace trimmed (for Sellers)
 */
fn find_match(snippet_lines: &[&str], md_joined: &str, md_chars: &[Vec<char>]) -> (usize, Option<(usize, usize)>) {
    // 1. exact check: the only way to get 100
    let needle = snippet_lines.join("\n");

    if let Some(offset) = md_joined.find(&needle) {
        let start = md_joined[..offset].matches('\n').count() + 1;
        let end = start + snippet_lines.len() - 1;

        return (100, Some((start, end)));
    }

    // 2. Sellers on lines: rows = lines of the snippet, columns = lines of the md file
    let p: Vec<Vec<char>> = snippet_lines.iter().map(|l| l.trim_end().chars().collect()).collect();

    let m = p.len();
    let n = md_chars.len();
    let w = n + 1;

    // cost[(i - 1) * n + (j - 1)] = cost of replacing line i of the snippet with line j of the md file
    let mut cost = vec![0.0f64; m * n];

    // d[i * w + j], first row stays 0: the match can start at any line of the md file for free
    let mut d = vec![0.0f64; (m + 1) * w];

    for i in 1..=m {
        d[i * w] = i as f64;

        for j in 1..=n {
            let c = line_cost(&p[i - 1], &md_chars[j - 1]);

            cost[(i - 1) * n + (j - 1)] = c;

            let replace = d[(i - 1) * w + (j - 1)] + c;
            let snippet_line_missing_in_md = d[(i - 1) * w + j] + 1.0;
            let extra_line_in_md = d[i * w + (j - 1)] + 1.0;

            d[i * w + j] = replace.min(snippet_line_missing_in_md).min(extra_line_in_md);
        }
    }

    // 3. minimum of the last row = distance and the last line of the match (first one wins)
    let mut end = 1;
    let mut distance = d[m * w + 1];

    for j in 2..=n {
        if d[m * w + j] < distance {
            distance = d[m * w + j];
            end = j;
        }
    }

    /*
     * 4. traceback to the first row = first line of the match.
     * Order of checks decides which of the equally good paths is taken:
     *   - similar lines (cost < 1) first
     *   - then "extra line in md": keeps going towards real matches of earlier lines of the snippet
     *   - then "line of the snippet missing in md": doesn't take any line of the md file
     *   - replacing with a different line (cost 1) is the last resort, so the range doesn't grow by unrelated lines
     */
    let mut i = m;
    let mut j = end;

    while i > 0 {
        let current = d[i * w + j];

        if j == 0 {
            i -= 1;
            continue;
        }

        let c = cost[(i - 1) * n + (j - 1)];

        if c < 1.0 && close(current, d[(i - 1) * w + (j - 1)] + c) {
            i -= 1;
            j -= 1;
        } else if close(current, d[i * w + (j - 1)] + 1.0) {
            j -= 1;
        } else if close(current, d[(i - 1) * w + j] + 1.0) {
            i -= 1;
        } else {
            i -= 1;
            j -= 1;
        }
    }

    let start = j + 1;

    // 5. percent. 100 is reserved for the exact substring, so "almost exact" is 99
    let ratio = (1.0 - distance / m as f64).max(0.0);

    let mut similarity = (ratio * 100.0 + EPSILON).floor() as usize;

    if similarity >= 100 {
        similarity = 99;
    }

    if start > end {
        // no line of the md file was used: every line of the snippet is "missing"
        (similarity, None)
    } else {
        (similarity, Some((start, end)))
    }
}

// header: 1-6 "#" at the very beginning of the line followed by a space
fn is_header(line: &str) -> bool {
    let hashes = line.chars().take_while(|c| *c == '#').count();

    hashes >= 1 && hashes <= 6 && line[hashes..].starts_with(' ')
}

/**
 * Splits the md file into chunks: header + everything up to the next header.
 * Text before the first header is a chunk too. "#" inside fenced code blocks (``` or ~~~) is not a header.
 * Returns list of (first line, last line), 1-based inclusive, covering the whole file.
 */
fn find_chunks(md_lines: &[&str]) -> Vec<(usize, usize)> {
    let mut starts: Vec<usize> = vec![1];

    // character of the fence we are inside of (a block opened with ``` is closed only by ```)
    let mut fence: Option<char> = None;

    for (index, line) in md_lines.iter().enumerate() {
        let trimmed = line.trim_start();

        match fence {
            Some(c) => {
                let closing: String = std::iter::repeat(c).take(3).collect();

                if trimmed.starts_with(&closing) {
                    fence = None;
                }
            }
            None => {
                if trimmed.starts_with("```") {
                    fence = Some('`');
                } else if trimmed.starts_with("~~~") {
                    fence = Some('~');
                } else if index > 0 && is_header(line) {
                    starts.push(index + 1);
                }
            }
        }
    }

    let mut chunks: Vec<(usize, usize)> = Vec::new();

    for (index, start) in starts.iter().enumerate() {
        let end = if index + 1 < starts.len() {
            starts[index + 1] - 1
        } else {
            md_lines.len()
        };

        chunks.push((*start, end));
    }

    chunks
}

/**
 * Chunks the match belongs to: every chunk covered by the match in at least `min_section_coverage` percent.
 * Returns (first line of the first selected chunk, last line of the last selected chunk) or None.
 */
fn section_range(chunks: &[(usize, usize)], start: usize, end: usize, min_section_coverage: usize) -> Option<(usize, usize)> {
    let mut result: Option<(usize, usize)> = None;

    for &(chunk_start, chunk_end) in chunks {
        let from = chunk_start.max(start);
        let to = chunk_end.min(end);

        // no common line with the match
        if from > to {
            continue;
        }

        let overlap = to - from + 1;
        let length = chunk_end - chunk_start + 1;

        if overlap * 100 >= min_section_coverage * length {
            result = match result {
                Some((first, _)) => Some((first, chunk_end)),
                None => Some((chunk_start, chunk_end)),
            };
        }
    }

    result
}

fn json_string(s: &str) -> String {
    let mut out = String::from("\"");

    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }

    out.push('"');

    out
}

fn json_number(value: Option<usize>) -> String {
    match value {
        Some(n) => n.to_string(),
        None => "null".to_string(),
    }
}

fn main() {
    // all problems are collected and printed together, nothing is processed when there is at least one
    let mut problems: Vec<String> = Vec::new();

    // ---- arguments
    let args: Vec<String> = env::args().skip(1).collect();

    let mut positional: Vec<String> = Vec::new();
    let mut min_similarity: usize = 50;
    let mut min_section_coverage: usize = 50;
    let mut search_file: Option<String> = None;
    let mut search_mode = false;
    let mut tags_mode = false;

    let mut i = 0;

    while i < args.len() {
        let arg = args[i].as_str();

        if arg == "--min-similarity" || arg == "--min-section-coverage" {
            let value = args.get(i + 1);
            let number = value.and_then(|v| v.parse::<usize>().ok()).filter(|v| *v <= 100);

            match number {
                Some(v) => {
                    if arg == "--min-similarity" {
                        min_similarity = v;
                    } else {
                        min_section_coverage = v;
                    }
                }
                None => problems.push(format!(
                    "{} needs an integer 0-100, got: {}",
                    arg,
                    value.map_or("nothing", |v| v.as_str())
                )),
            }

            i += 2;
        } else if arg == "--search" {
            search_mode = true;

            match args.get(i + 1) {
                Some(v) => search_file = Some(v.clone()),
                None => problems.push("--search needs a path to the file with json of the query, got: nothing".to_string()),
            }

            i += 2;
        } else if arg == "--tags" {
            tags_mode = true;

            i += 1;
        } else if arg.starts_with("--") {
            problems.push(format!("unknown option: {}", arg));

            i += 1;
        } else {
            positional.push(arg.to_string());

            i += 1;
        }
    }

    let mode = if search_mode {
        Mode::Search
    } else if tags_mode {
        Mode::Tags
    } else {
        Mode::Match
    };

    if search_mode && tags_mode {
        problems.push("--search and --tags can't be used together".to_string());
    }

    match mode {
        Mode::Match => {
            if positional.len() != 1 {
                problems.push(format!(
                    "expected exactly one argument (path to the md file), got {}",
                    positional.len()
                ));
            }
        }
        Mode::Search | Mode::Tags => {
            if !positional.is_empty() {
                problems.push(format!(
                    "--search and --tags don't take the md file, unexpected argument: {}",
                    positional.join(" ")
                ));
            }
        }
    }

    // ---- query of --search (a file, also what bash gives for <(...): /dev/fd/63)
    let mut query: Option<search::Query> = None;

    if let Some(file) = &search_file {
        match fs::read_to_string(file) {
            Ok(text) => query = search::parse_query(&text, &mut problems),
            Err(e) => problems.push(format!("search query can't be read: {} ({})", file, e)),
        }
    }

    // ---- md file
    let mut md_path = String::new();
    let mut md_content = String::new();

    if matches!(mode, Mode::Match) && positional.len() == 1 {
        md_path = positional[0].clone();

        if let Some(content) = read_file("md file", &md_path, &mut problems) {
            md_content = content;
        }
    }

    // ---- list of snippets from stdin
    let mut snippet_paths: Vec<String> = Vec::new();

    if io::stdin().is_terminal() {
        problems.push("stdin is not piped: list of snippets is expected on stdin (one path per line)".to_string());
    } else {
        let mut bytes: Vec<u8> = Vec::new();

        match io::stdin().read_to_end(&mut bytes) {
            Ok(_) => {
                for line in String::from_utf8_lossy(&bytes).lines() {
                    let path = line.trim();

                    if !path.is_empty() {
                        snippet_paths.push(path.to_string());
                    }
                }
            }
            Err(e) => problems.push(format!("can't read stdin: {}", e)),
        }
    }

    // ---- directory of snippets (AGENTS_MD_SNIPPETS_DIR)
    let dir = snippets_dir(&mut problems);

    // ---- snippets
    let mut snippets: Vec<Snippet> = Vec::new();

    for path in &snippet_paths {
        if let Some(content) = read_file("snippet", path, &mut problems) {
            // only validation here, the body is cut again below when everything is known to be fine
            if let Some(message) = snippet_body(&content).err() {
                problems.push(format!("snippet {}: {}", message, path));
                continue;
            }

            // without the dir the problem is already reported, nothing will be printed anyway
            if let Some(dir) = &dir {
                match (relative_to_snippets_dir(dir, path), snippet_meta(&content)) {
                    (Ok(relative), Ok(meta)) => snippets.push(Snippet {
                        path: relative,
                        meta,
                        content,
                    }),
                    (Err(message), _) => problems.push(message),
                    (_, Err(message)) => problems.push(format!(
                        "snippet has invalid yaml in the metadata section: {} ({})",
                        path, message
                    )),
                }
            }
        }
    }

    if !problems.is_empty() {
        eprintln!(
            "matcher error: {} problem{} found:",
            problems.len(),
            if problems.len() == 1 { "" } else { "s" }
        );

        for problem in &problems {
            eprintln!("  {}", problem);
        }

        process::exit(1);
    }

    // ---- everything is in memory, from here nothing can fail

    // distinct, sorted tags of all snippets: printed in every mode
    let all_tags: BTreeSet<&str> = snippets.iter().flat_map(|s| s.meta.tags.iter().map(|t| t.as_str())).collect();

    let tags_json = format!(
        "[{}]",
        all_tags.iter().map(|t| json_string(t)).collect::<Vec<String>>().join(",")
    );

    match mode {
        Mode::Tags => {
            println!("{{\"tags\":{}}}", tags_json);

            return;
        }
        Mode::Search => {
            // query is always there: without it there is a problem reported above
            if let Some(query) = &query {
                println!("{{\"list\":[{}],\"tags\":{}}}", search::run(&snippets, query), tags_json);
            }

            return;
        }
        Mode::Match => {}
    }

    let md_lines: Vec<&str> = md_content.lines().collect();
    let md_joined = md_lines.join("\n");
    let md_chars: Vec<Vec<char>> = md_lines.iter().map(|l| l.trim_end().chars().collect()).collect();

    let chunks = find_chunks(&md_lines);

    let mut items: Vec<String> = Vec::new();

    for snippet in &snippets {
        // body = snippet without the metadata section, validated above so it can't fail here
        let lines: Vec<&str> = snippet_body(&snippet.content).unwrap_or_default();

        let (similarity, range) = find_match(&lines, &md_joined, &md_chars);

        // below --min-similarity the snippet is "not found": positions are null, similarity stays
        let found = if similarity >= min_similarity { range } else { None };

        let section = match found {
            Some((start, end)) => section_range(&chunks, start, end, min_section_coverage),
            None => None,
        };

        items.push(format!(
            "{{\"snippet\":{},\"similarity\":{},\"similarity_start\":{},\"similarity_end\":{},\"md_section_start\":{},\"md_section_end\":{}}}",
            json_string(&snippet.path),
            similarity,
            json_number(found.map(|r| r.0)),
            json_number(found.map(|r| r.1)),
            json_number(section.map(|r| r.0)),
            json_number(section.map(|r| r.1)),
        ));
    }

    println!(
        "{{\"md_file\":{},\"list\":[{}],\"tags\":{}}}",
        json_string(&md_path),
        items.join(","),
        tags_json
    );
}
