/*
 * cmd "projects_search": ranks projects (json files of AGENTS_MD_MATCHER_DIR/projects kept in memory, projects.rs)
 * against a query. Full spec: MATCHER.md "Search of projects".
 *
 * Why here and not in express: all projects are already parsed in memory of this process (and follow the disk
 * through the watcher), so the search touches no file at all - fast enough to run on every key typed in the UI.
 *
 *   echo '{"cmd":"projects_search","query":{"name":"play app"}}' | /bin/bash request.sh
 *   echo '{"cmd":"projects_search","query":{"snippets":"grug","md_files":"claude","priority":["snippets"]}}' | /bin/bash request.sh
 *   echo '{"cmd":"projects_search"}' | /bin/bash request.sh        # all projects, no score
 *
 * Query (every key optional, all four criteria are fuzzy - the same rules as "description" of cmd "search"):
 *
 *   {
 *     "name": "play app",                   against the name of the project (json file without .json)
 *     "project_dir": "special web",         against "project_dir"
 *     "md_files": "claude",                 against paths of all "md_files[].md_file"
 *     "snippets": "grug",                   against paths of all "md_files[].snippets"
 *     "snippets_list": ["css/nesting.md"],  exact paths of snippets (not fuzzy): part of the criterion "snippets"
 *     "priority": ["snippets", "name"]      which criterion is more important, first = the most
 *   }
 *
 * "snippets_list" is not a criterion of its own (it is not in "priority"), it is the exact half of "snippets":
 *   only "snippets_list"       score of "snippets" = percent of the given paths which the project lists
 *                              (in "snippets" of any of its md files): 2 of 3 listed -> 66.67
 *   only "snippets"            the fuzzy score, as before
 *   both                       average of the two
 *
 * Steps:
 *   1. every criterion given in the query gives a score 0-100 for every project
 *   2. scores are joined into one "score" 0-100: weighted average, weight halves with every position in priority
 *   3. all projects are returned (also the ones with score 0), sorted: the best first, the same score: by name
 *
 * Words of projects are split on every request (not kept in memory like words of snippets): it is a few short
 * strings per project.
 */

use std::collections::BTreeMap;

use crate::json::{self, Json, Kind};
use crate::projects::Project;
use crate::search::{json_score, text_score, words};

#[derive(Clone, Copy, PartialEq)]
enum Field {
    Name,
    ProjectDir,
    MdFiles,
    Snippets,
}

/**
 * Names of criteria. The order here is the default priority (used for criteria not listed in "priority")
 * and the index of a criterion in arrays below (`Field as usize`).
 */
const FIELDS: [(Field, &str); 4] = [
    (Field::Name, "name"),
    (Field::ProjectDir, "project_dir"),
    (Field::MdFiles, "md_files"),
    (Field::Snippets, "snippets"),
];

const ALLOWED: &str = "name, project_dir, md_files, snippets";

pub struct Query {
    // words of every criterion of the query (lowercase, distinct), index = Field as usize. Empty = not given
    texts: [Vec<Vec<char>>; 4],
    // "snippets_list": exact paths of snippets (trimmed, distinct). Empty = not given
    snippets_list: Vec<String>,
    // all four criteria: the ones from "priority" first, then the rest in the default order
    order: Vec<Field>,
}

/**
 * Json of the query ("query" of the request) -> Query. On any problem adds messages to `problems` and returns None.
 * Unknown keys are errors: a typo in a key ("projct_dir") would silently search for nothing.
 */
pub fn parse_query(value: &Json, problems: &mut Vec<String>) -> Option<Query> {
    let before = problems.len();

    let entries = match value {
        Json::Object(entries) => entries,
        other => {
            problems.push(format!("projects search query: json has to be an object, got {}", other.kind()));

            return None;
        }
    };

    let mut query = Query {
        texts: [Vec::new(), Vec::new(), Vec::new(), Vec::new()],
        snippets_list: Vec::new(),
        order: Vec::new(),
    };

    for (key, value) in entries {
        if let Some((field, _)) = FIELDS.iter().find(|(_, name)| *name == key.as_str()) {
            match value {
                Json::String(text) => query.texts[*field as usize] = words(text),
                Json::Null => {}
                other => problems.push(format!(
                    "projects search query: '{}' has to be a string, got {}",
                    key,
                    other.kind()
                )),
            }

            continue;
        }

        if key == "snippets_list" {
            match value {
                Json::Array(items) => {
                    for item in items {
                        match item.as_str().map(|path| path.trim()) {
                            Some("") => {}
                            Some(path) if query.snippets_list.iter().any(|p| p == path) => {}
                            Some(path) => query.snippets_list.push(path.to_string()),
                            None => problems.push(format!(
                                "projects search query: 'snippets_list' has to be an array of strings, it has {} inside",
                                item.kind()
                            )),
                        }
                    }
                }
                Json::Null => {}
                other => problems.push(format!(
                    "projects search query: 'snippets_list' has to be an array of strings, got {}",
                    other.kind()
                )),
            }

            continue;
        }

        if key != "priority" {
            problems.push(format!(
                "projects search query: unknown key '{}' (allowed: {}, snippets_list, priority)",
                key, ALLOWED
            ));

            continue;
        }

        let items = match value {
            Json::Array(items) => items,
            Json::Null => continue,
            other => {
                problems.push(format!(
                    "projects search query: 'priority' has to be an array of strings, got {}",
                    other.kind()
                ));

                continue;
            }
        };

        for item in items {
            let name = match item.as_str() {
                Some(name) => name,
                None => {
                    problems.push(format!(
                        "projects search query: 'priority' has to be an array of strings, it has {} inside",
                        item.kind()
                    ));

                    continue;
                }
            };

            match FIELDS.iter().find(|(_, n)| *n == name) {
                Some((field, _)) if query.order.contains(field) => {
                    problems.push(format!("projects search query: 'priority' has '{}' more than once", name))
                }
                Some((field, _)) => query.order.push(*field),
                None => problems.push(format!(
                    "projects search query: 'priority' has unknown element '{}' (allowed: {})",
                    name, ALLOWED
                )),
            }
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
 * Ranks projects and returns json of "list" (without the brackets). Always all projects: matching ones on the top.
 * Query without any criterion (everything empty): all projects, "score": null, sorted by name.
 * Project with an invalid json file: only its name can be found, "project_dir": null, "md_files": [], "error": message.
 *
 *   {"name":"github.com:a__b.git","score":67,"scores":{"name":100,"project_dir":null,"md_files":0,"snippets":null},
 *    "project_dir":"a/b","md_files":[{"md_file":"AGENTS.md","snippets":["css/nesting.md"]}],"error":null}
 */
pub fn run(projects: &BTreeMap<String, Result<Project, String>>, query: &Query) -> String {
    // criteria present in the query, the most important first
    let active: Vec<Field> = query
        .order
        .iter()
        .copied()
        .filter(|field| {
            !query.texts[*field as usize].is_empty() || (*field == Field::Snippets && !query.snippets_list.is_empty())
        })
        .collect();

    // (score, name, json of the row)
    let mut rows: Vec<(f64, String, String)> = Vec::new();

    for (name, entry) in projects {
        let project = entry.as_ref().ok();

        // text of every criterion, index = Field as usize. Paths are joined: words() splits them again
        let texts: [String; 4] = [
            name.clone(),
            project.map(|p| p.project_dir.clone()).unwrap_or_default(),
            project
                .map(|p| p.md_files.iter().map(|row| row.md_file.as_str()).collect::<Vec<&str>>().join(" "))
                .unwrap_or_default(),
            project
                .map(|p| {
                    p.md_files
                        .iter()
                        .flat_map(|row| row.snippets.iter().map(|s| s.as_str()))
                        .collect::<Vec<&str>>()
                        .join(" ")
                })
                .unwrap_or_default(),
        ];

        let mut scores: [Option<f64>; 4] = [None; 4];

        let mut sum = 0.0;
        let mut weights = 0.0;

        for (position, field) in active.iter().enumerate() {
            let index = *field as usize;

            // parts of the score of this criterion: fuzzy text, and for "snippets" also the exact list
            let mut parts: Vec<f64> = Vec::new();

            if !query.texts[index].is_empty() {
                parts.push(text_score(&query.texts[index], &words(&texts[index])));
            }

            if *field == Field::Snippets && !query.snippets_list.is_empty() {
                let listed = query
                    .snippets_list
                    .iter()
                    .filter(|path| {
                        project.is_some_and(|p| p.md_files.iter().any(|row| row.snippets.iter().any(|s| s == *path)))
                    })
                    .count();

                parts.push(listed as f64 * 100.0 / query.snippets_list.len() as f64);
            }

            let score = parts.iter().sum::<f64>() / parts.len() as f64;

            // weight halves with every position: the first criterion weighs more than all the next ones together
            let weight = 2f64.powi((active.len() - 1 - position) as i32);

            sum += score * weight;
            weights += weight;

            scores[index] = Some(score);
        }

        let total = if active.is_empty() { None } else { Some(sum / weights) };

        let md_files: Vec<String> = project
            .map(|p| {
                p.md_files
                    .iter()
                    .map(|row| {
                        format!(
                            "{{\"md_file\":{},\"snippets\":{}}}",
                            json::string(&row.md_file),
                            json::string_list(&row.snippets)
                        )
                    })
                    .collect()
            })
            .unwrap_or_default();

        // projects where nothing matched (score 0) stay in the list too: the search only orders, never limits
        rows.push((
            total.unwrap_or(0.0),
            name.clone(),
            format!(
                "{{\"name\":{},\"score\":{},\"scores\":{{\"name\":{},\"project_dir\":{},\"md_files\":{},\"snippets\":{}}},\"project_dir\":{},\"md_files\":[{}],\"error\":{}}}",
                json::string(name),
                json_score(total),
                json_score(scores[Field::Name as usize]),
                json_score(scores[Field::ProjectDir as usize]),
                json_score(scores[Field::MdFiles as usize]),
                json_score(scores[Field::Snippets as usize]),
                json::optional_string(&project.map(|p| p.project_dir.clone())),
                md_files.join(","),
                json::optional_string(&entry.as_ref().err().cloned()),
            ),
        ));
    }

    // the best first, the same score: by name
    rows.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal).then(a.1.cmp(&b.1)));

    rows.into_iter().map(|row| row.2).collect::<Vec<String>>().join(",")
}
