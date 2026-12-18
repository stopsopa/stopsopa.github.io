/*
 * cmd "search": ranks snippets against a query. Full spec: MATCHER.md "Search".
 *
 *   echo '{"cmd":"search","query":{"tags":["css"]}}' | /bin/bash request.sh
 *
 * Query (every key optional):
 *
 *   {
 *     "path": "style/web coding",               fuzzy, against the whole path of the snippet (directories + file name)
 *     "description": "type stripping",          fuzzy, against "description" of the metadata
 *     "body": "tsconfig strict",                fuzzy, against the body
 *     "tags": ["node", "typescript"],           counting, against "tags" of the metadata
 *     "dir": ["node_js", "typescript"],         counting, against directories of the snippet path
 *     "priority": ["tags", "description"]       which criterion is more important, first = the most
 *   }
 *
 * Steps:
 *   1. every criterion given in the query gives a score 0-100 for every snippet
 *   2. scores are joined into one "score" 0-100: weighted average, weight halves with every position in priority
 *   3. all snippets are returned (also the ones with score 0), sorted: the best first, the same score: by path
 *
 * Words of the description and of the body of every snippet are split once, when the snippet is loaded
 * (snippet.rs), here only words of the query are split.
 */

use std::collections::BTreeMap;

use crate::json::{self, Json, Kind};
use crate::matching::levenshtein;
use crate::snippet::Snippet;

#[derive(Clone, Copy, PartialEq)]
pub enum Field {
    Description,
    Body,
    Tags,
    Dir,
    Path,
}

/**
 * Names of criteria. The order here is the default priority (used for criteria not listed in "priority"):
 * what user describes directly first, the long fuzzy text of the body last.
 */
const FIELDS: [(Field, &str); 5] = [
    (Field::Description, "description"),
    (Field::Path, "path"),
    (Field::Tags, "tags"),
    (Field::Dir, "dir"),
    (Field::Body, "body"),
];

/**
 * Two words which differ this much or more (levenshtein / length of the longer word) are different words: score 0.
 * Without it every word "matches" every other word a little and unrelated snippets get into the result.
 * Reaching the limit is already "different": "codi" vs "node" (2 of 4 letters changed, 0.5) are not a typo.
 */
const WORD_SAME_LIMIT: f64 = 0.5;

pub struct Query {
    // words of "description", "body" and "path" of the query (lowercase, distinct)
    description: Vec<Vec<char>>,
    body: Vec<Vec<char>>,
    path: Vec<Vec<char>>,
    // lowercase, distinct
    tags: Vec<String>,
    dir: Vec<String>,
    // all five criteria: the ones from "priority" first, then the rest in the default order
    order: Vec<Field>,
}

// text -> lowercase distinct words (letters, digits and "_", everything else separates words)
pub fn words(text: &str) -> Vec<Vec<char>> {
    let mut list: Vec<Vec<char>> = Vec::new();

    for word in text.to_lowercase().split(|c: char| !c.is_alphanumeric() && c != '_') {
        let chars: Vec<char> = word.chars().collect();

        if !chars.is_empty() && !list.contains(&chars) {
            list.push(chars);
        }
    }

    list
}

// text -> lowercase words, repeated ones kept: path "style/coding-style.md" -> style, coding, style, md
// (for path_score: every occurrence counts)
pub fn all_words(text: &str) -> Vec<Vec<char>> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric() && c != '_')
        .filter(|word| !word.is_empty())
        .map(|word| word.chars().collect())
        .collect()
}

// trimmed, lowercase, distinct, without empty ones
fn normalise(list: Vec<String>) -> Vec<String> {
    let mut result: Vec<String> = Vec::new();

    for item in list {
        let item = item.trim().to_lowercase();

        if !item.is_empty() && !result.contains(&item) {
            result.push(item);
        }
    }

    result
}

fn string_value(key: &str, value: &Json, problems: &mut Vec<String>) -> String {
    match value {
        Json::String(s) => s.clone(),
        Json::Null => String::new(),
        other => {
            problems.push(format!("search query: '{}' has to be a string, got {}", key, other.kind()));

            String::new()
        }
    }
}

fn list_value(key: &str, value: &Json, problems: &mut Vec<String>) -> Vec<String> {
    let mut list: Vec<String> = Vec::new();

    match value {
        Json::Array(items) => {
            for item in items {
                match item {
                    Json::String(s) => list.push(s.clone()),
                    other => problems.push(format!(
                        "search query: '{}' has to be an array of strings, it has {} inside",
                        key,
                        other.kind()
                    )),
                }
            }
        }
        Json::Null => {}
        other => problems.push(format!(
            "search query: '{}' has to be an array of strings, got {}",
            key,
            other.kind()
        )),
    }

    list
}

/**
 * Json of the query ("query" of the request) -> Query. On any problem adds messages to `problems` and returns None.
 * Unknown keys are errors: a typo in a key ("descripton") would silently search for nothing.
 */
pub fn parse_query(value: &Json, problems: &mut Vec<String>) -> Option<Query> {
    let before = problems.len();

    let entries = match value {
        Json::Object(entries) => entries,
        other => {
            problems.push(format!("search query: json has to be an object, got {}", other.kind()));

            return None;
        }
    };

    let mut query = Query {
        description: Vec::new(),
        body: Vec::new(),
        path: Vec::new(),
        tags: Vec::new(),
        dir: Vec::new(),
        order: Vec::new(),
    };

    for (key, value) in entries {
        match key.as_str() {
            "description" => query.description = words(&string_value(key, value, problems)),
            "body" => query.body = words(&string_value(key, value, problems)),
            "path" => query.path = words(&string_value(key, value, problems)),
            "tags" => query.tags = normalise(list_value(key, value, problems)),
            "dir" => {
                // "node_js/typescript" is the same as two segments
                let segments = list_value(key, value, problems)
                    .iter()
                    .flat_map(|s| s.split('/').map(|p| p.to_string()).collect::<Vec<String>>())
                    .collect();

                query.dir = normalise(segments);
            }
            "priority" => {
                for name in list_value(key, value, problems) {
                    match FIELDS.iter().find(|(_, n)| *n == name) {
                        Some((field, _)) => {
                            if query.order.contains(field) {
                                problems.push(format!("search query: 'priority' has '{}' more than once", name));
                            } else {
                                query.order.push(*field);
                            }
                        }
                        None => problems.push(format!(
                            "search query: 'priority' has unknown element '{}' (allowed: description, body, tags, dir, path)",
                            name
                        )),
                    }
                }
            }
            other => problems.push(format!(
                "search query: unknown key '{}' (allowed: description, body, tags, dir, path, priority)",
                other
            )),
        }
    }

    for (field, _) in FIELDS {
        if !query.order.contains(&field) {
            query.order.push(field);
        }
    }

    if problems.len() > before {
        None
    } else {
        Some(query)
    }
}

/**
 * How well word of the query `q` is matched by word of the text `w`, 0 - 1:
 *   1           - the same word
 *   0.8 .. 1    - `w` contains `q` ("script" in "typescript", also what was typed so far: "types"),
 *                 the bigger part of `w` is covered the better
 *   0.5 .. 1    - similar words (typo): 1 - levenshtein / length of the longer one, above 0.5 only
 *   0           - different words (see WORD_SAME_LIMIT)
 */
fn word_similarity(q: &[char], w: &[char]) -> f64 {
    if q == w {
        return 1.0;
    }

    if q.len() < w.len() && w.windows(q.len()).any(|part| part == q) {
        return 0.8 + 0.2 * q.len() as f64 / w.len() as f64;
    }

    let longer = q.len().max(w.len());
    let shorter = q.len().min(w.len());

    // cheap exit: difference of lengths alone is already over the limit, no need to run levenshtein
    if (longer - shorter) as f64 / longer as f64 >= WORD_SAME_LIMIT {
        return 0.0;
    }

    let ratio = levenshtein(q, w) as f64 / longer as f64;

    if ratio >= WORD_SAME_LIMIT {
        0.0
    } else {
        1.0 - ratio
    }
}

// fuzzy score 0-100: for every word of the query its best match among words of the text, then the average
// (also used by projects_search.rs)
pub fn text_score(query: &[Vec<char>], text: &[Vec<char>]) -> f64 {
    let mut sum = 0.0;

    for q in query {
        let mut best: f64 = 0.0;

        for w in text {
            best = best.max(word_similarity(q, w));

            if best >= 1.0 {
                break;
            }
        }

        sum += best;
    }

    sum / query.len() as f64 * 100.0
}

/**
 * Fuzzy score of the path 0-100: like text_score, but every occurrence of a word of the query counts, so the path
 * which has it more times is higher. For every word of the query its similarities to all words of the path are
 * joined as "at least one of them matches": 1 - (1 - s1) * (1 - s2) * ... - never above 1, one exact match
 * already gives 1, each next partial match brings it closer to 1.
 *
 *   query "tyle", "style" is 0.96:  style/react.md -> 96,  style/general-coding-style.md -> 1 - 0.04 * 0.04 -> 100
 */
fn path_score(query: &[Vec<char>], path: &[Vec<char>]) -> f64 {
    let mut sum = 0.0;

    for q in query {
        let mut miss = 1.0;

        for w in path {
            miss *= 1.0 - word_similarity(q, w);
        }

        sum += 1.0 - miss;
    }

    sum / query.len() as f64 * 100.0
}

// counting score 0-100: how many of the wanted elements the snippet has
fn count_score(wanted: &[String], has: &[String]) -> f64 {
    let found = wanted.iter().filter(|w| has.contains(w)).count();

    found as f64 / wanted.len() as f64 * 100.0
}

pub fn json_score(score: Option<f64>) -> String {
    match score {
        Some(value) => (value.round() as usize).to_string(),
        None => "null".to_string(),
    }
}

/**
 * Ranks snippets and returns json of "list" (without the brackets). Always all snippets: matching ones on the top.
 * Query without any criterion (everything empty): all snippets, "score": null, sorted by path.
 * `usage`: path of a snippet -> number of projects which list it (Projects::snippet_usage()), goes to "projects"
 * of every row (not there: 0). Only information, not a criterion of the search.
 */
pub fn run(snippets: &[&Snippet], query: &Query, usage: &BTreeMap<String, usize>) -> String {
    // criteria present in the query, the most important first
    let active: Vec<Field> = query
        .order
        .iter()
        .copied()
        .filter(|field| match field {
            Field::Description => !query.description.is_empty(),
            Field::Body => !query.body.is_empty(),
            Field::Tags => !query.tags.is_empty(),
            Field::Dir => !query.dir.is_empty(),
            Field::Path => !query.path.is_empty(),
        })
        .collect();

    // (score, path, json of the row)
    let mut rows: Vec<(f64, String, String)> = Vec::new();

    for snippet in snippets {
        let mut scores: [Option<f64>; 5] = [None; 5];

        let mut sum = 0.0;
        let mut weights = 0.0;

        for (position, field) in active.iter().enumerate() {
            let score = match field {
                Field::Description => text_score(&query.description, &snippet.description_words),
                Field::Body => text_score(&query.body, &snippet.body_words),
                // whole path relative to the snippets dir, file name included: "style/web-general-coding-style.md"
                Field::Path => path_score(&query.path, &snippet.path_words),
                Field::Tags => count_score(&query.tags, &snippet.meta.tags),
                Field::Dir => {
                    // directories of the path relative to the snippets dir, without the file name
                    let mut segments: Vec<String> = snippet.path.split('/').map(|s| s.to_lowercase()).collect();

                    segments.pop();

                    count_score(&query.dir, &segments)
                }
            };

            // weight halves with every position: the first criterion weighs more than all the next ones together
            let weight = 2f64.powi((active.len() - 1 - position) as i32);

            sum += score * weight;
            weights += weight;

            scores[*field as usize] = Some(score);
        }

        let total = if active.is_empty() { None } else { Some(sum / weights) };

        // snippets where nothing matched (score 0) stay in the list too: the search only orders, never limits
        rows.push((
            total.unwrap_or(0.0),
            snippet.path.clone(),
            format!(
                "{{\"snippet\":{},\"score\":{},\"scores\":{{\"description\":{},\"body\":{},\"tags\":{},\"dir\":{},\"path\":{}}},\"projects\":{},\"description\":{},\"created\":{},\"tags\":{}}}",
                json::string(&snippet.path),
                json_score(total),
                json_score(scores[Field::Description as usize]),
                json_score(scores[Field::Body as usize]),
                json_score(scores[Field::Tags as usize]),
                json_score(scores[Field::Dir as usize]),
                json_score(scores[Field::Path as usize]),
                usage.get(&snippet.path).copied().unwrap_or(0),
                json::optional_string(&snippet.meta.description),
                json::optional_string(&snippet.meta.created),
                json::string_list(&snippet.meta.tags),
            ),
        ));
    }

    // the best first, the same score: by path
    rows.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal).then(a.1.cmp(&b.1)));

    rows.into_iter().map(|row| row.2).collect::<Vec<String>>().join(",")
}
