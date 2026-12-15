/*
 * One snippet file <-> structure in memory. Full spec: MATCHER.md "Metadata section of a snippet", "Tags".
 *
 *   snippet::load(dir, "css/nesting.md")  -> None                  file doesn't exist / is not a file
 *                                         -> Some(Ok(Snippet))     parsed: metadata + body + words for search
 *                                         -> Some(Err(message))    invalid file, message is ready for "errors"
 *
 *   snippet::encode(&[("description", "Rule: use css"), ("tags", "css, node")], "body")
 *     -> "---\ndescription: \"Rule: use css\"\ntags: css, node\n---\n\nbody\n"
 *
 * File format:
 *
 *   ---
 *   description: Some description
 *   created: 2025-06-10 12:50:40
 *   tags: node, typescript
 *   ---
 *
 *   body
 *
 * Parsing is done once, when the file is loaded into the state (state.rs) - requests work only on the result.
 */

use std::fs;
use std::path::Path;

use yaml_rust2::{Yaml, YamlLoader};

use crate::json;
use crate::search::{all_words, words};

// what is read from the metadata section of a snippet, see parse_meta()
#[derive(Clone, Debug, PartialEq)]
pub struct Meta {
    pub description: Option<String>,
    pub created: Option<String>,
    // lowercase, distinct, in the order of the file
    pub tags: Vec<String>,
    // all keys of the top level mapping with their values as text, in the order of the file
    // (sequence is joined with ", "). Update of a snippet (crud.rs) keeps keys it doesn't know from here.
    pub entries: Vec<(String, String)>,
}

// one valid snippet, everything requests need is already computed
#[derive(Clone, Debug, PartialEq)]
pub struct Snippet {
    // relative to AGENTS_MD_STORAGE/snippets, separator "/"
    pub path: String,
    pub meta: Meta,
    // lines of the body, without empty lines at the beginning and at the end
    pub body: Vec<String>,
    // lowercase distinct words of the description and of the body, for fuzzy search (search.rs)
    pub description_words: Vec<Vec<char>>,
    pub body_words: Vec<Vec<char>>,
    // lowercase words of the path, repeated ones kept: every occurrence counts in the score (search.rs path_score)
    // "style/web-general-coding-style.md" -> style, web, general, coding, style, md
    pub path_words: Vec<Vec<char>>,
}

// separator of the metadata section: line with only 3 or more dashes (whitespace around is ignored)
fn is_separator(line: &str) -> bool {
    let trimmed = line.trim();

    trimmed.len() >= 3 && trimmed.chars().all(|c| c == '-')
}

/**
 * Splits content of a snippet into (lines of the metadata, lines of the body).
 * Body is without empty lines at the beginning and at the end. Both forms are fine:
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
 * Err = message for the list of errors (without the path).
 */
fn split(content: &str) -> Result<(Vec<&str>, Vec<&str>), &'static str> {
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

    Ok((lines[metadata_start..closing].to_vec(), body))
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

// trimmed, lowercase, distinct, without empty ones, order kept
pub fn normalise_tags(list: &[String]) -> Vec<String> {
    let mut result: Vec<String> = Vec::new();

    for raw in list {
        let tag = raw.trim().to_lowercase();

        if !tag.is_empty() && !result.contains(&tag) {
            result.push(tag);
        }
    }

    result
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
 * Metadata which is valid yaml but not a mapping (just some text) gives empty Meta.
 * Err = message of the yaml parser (with line and column inside of the metadata section).
 */
fn parse_meta(text: &str) -> Result<Meta, String> {
    let mut meta = Meta {
        description: None,
        created: None,
        tags: Vec::new(),
        entries: Vec::new(),
    };

    let docs = YamlLoader::load_from_str(text).map_err(|e| e.to_string())?;

    let hash = match docs.first() {
        Some(Yaml::Hash(hash)) => hash,
        _ => return Ok(meta),
    };

    for (key, value) in hash.iter() {
        let key = match yaml_scalar(key) {
            Some(key) => key,
            None => continue,
        };

        let text = match value {
            Yaml::Array(items) => items.iter().filter_map(yaml_scalar).collect::<Vec<String>>().join(", "),
            other => match yaml_scalar(other) {
                Some(text) => text,
                None => continue,
            },
        };

        // value is written back as one line "key: value"
        meta.entries.push((key, text.replace('\r', "").replace('\n', " ")));
    }

    let get = |key: &str| hash.get(&Yaml::String(key.to_string()));

    meta.description = get("description").or_else(|| get("descripton")).and_then(yaml_scalar);

    meta.created = get("created").and_then(yaml_scalar);

    let raw_tags: Vec<String> = match get("tags").or_else(|| get("tag")) {
        Some(Yaml::Array(items)) => items.iter().filter_map(yaml_scalar).collect(),
        Some(other) => match yaml_scalar(other) {
            Some(list) => list.split(',').map(|t| t.to_string()).collect(),
            None => Vec::new(),
        },
        None => Vec::new(),
    };

    meta.tags = normalise_tags(&raw_tags);

    Ok(meta)
}

/**
 * Content of a file -> Snippet. `path` is relative to the snippets dir, it lands in the Snippet and in messages.
 * Err = complete message for "errors" of responses and for the log:
 *
 *   snippet is empty: css/a.md
 *   snippet has no metadata section (some text and then a line of 3 or more dashes is required before the body): css/a.md
 *   snippet has no body after the metadata section: css/a.md
 *   snippet has invalid yaml in the metadata section: css/a.md (message of the parser)
 */
pub fn parse(path: &str, content: &str) -> Result<Snippet, String> {
    let (meta_lines, body) = split(content).map_err(|message| format!("snippet {}: {}", message, path))?;

    let meta = parse_meta(&meta_lines.join("\n"))
        .map_err(|message| format!("snippet has invalid yaml in the metadata section: {} ({})", path, message))?;

    let body: Vec<String> = body.iter().map(|l| l.to_string()).collect();

    Ok(Snippet {
        path: path.to_string(),
        description_words: words(meta.description.as_deref().unwrap_or("")),
        body_words: words(&body.join("\n")),
        path_words: all_words(path),
        meta,
        body,
    })
}

/**
 * Reads and parses one file of the snippets dir. `rel` is relative to `dir`.
 * None = there is no such file (removed, or it is a directory) - the caller removes it from the state.
 */
pub fn load(dir: &Path, rel: &str) -> Option<Result<Snippet, String>> {
    let path = dir.join(rel);

    match fs::metadata(&path) {
        Ok(metadata) if metadata.is_file() => {}
        _ => return None,
    }

    match fs::read_to_string(&path) {
        Ok(content) => Some(parse(rel, &content)),
        Err(e) => Some(Err(format!("snippet can't be read: {} ({})", rel, e))),
    }
}

/**
 * Text -> value of yaml. Plain when it is safe: starts with a letter or a digit, no ": " and no " #" inside,
 * no ":" at the end, is not "null". Anything else in double quotes (json string is a valid double quoted scalar
 * of yaml). Numbers / true stay plain: parse_meta() reads every scalar as text.
 *
 *   quote("Use css")        -> Use css
 *   quote("Rule: use css")  -> "Rule: use css"
 */
fn quote(value: &str) -> String {
    let plain = value.chars().next().map_or(false, |c| c.is_alphanumeric())
        && !value.contains(": ")
        && !value.contains(" #")
        && !value.ends_with(':')
        && value.to_lowercase() != "null";

    if plain {
        value.to_string()
    } else {
        json::string(value)
    }
}

/**
 * (key, value) pairs of the metadata + body -> content of a snippet file.
 * Always the form with the leading separator (prettier safe, see MATCHER.md WARNING), one empty line after
 * the closing separator, body without empty lines around, new line at the end of the file.
 * The caller makes sure there is at least one entry and no new line in keys / values.
 */
pub fn encode(entries: &[(String, String)], body: &str) -> String {
    let mut lines: Vec<String> = vec!["---".to_string()];

    for (key, value) in entries {
        lines.push(format!("{}: {}", key.trim(), quote(value.trim())));
    }

    lines.push("---".to_string());
    lines.push(String::new());

    let mut body_lines: Vec<&str> = body.lines().collect();

    while body_lines.first().map_or(false, |l| l.trim().is_empty()) {
        body_lines.remove(0);
    }

    while body_lines.last().map_or(false, |l| l.trim().is_empty()) {
        body_lines.pop();
    }

    for line in body_lines {
        lines.push(line.to_string());
    }

    lines.join("\n") + "\n"
}
