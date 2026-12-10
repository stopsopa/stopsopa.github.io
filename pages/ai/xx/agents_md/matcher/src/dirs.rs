/*
 * cmd "dirs": directories of the library which match a typed phrase. Full spec: MATCHER.md "Dirs".
 * Made for the field "dir" of the search in the UI: suggestions while typing.
 *
 *   echo '{"cmd":"dirs","query":"no"}' | /bin/bash request.sh
 *     -> {"ok":true,"data":{"list":["fild/no/directory/","node_js/","node_js/test/","abc/banano/"],"tags":[...],"errors":[]}}
 *
 * Steps:
 *   1. directories: every directory on the path of every valid snippet ("a/b/c.md" -> "a/", "a/b/"), distinct
 *   2. kept: the ones which contain the phrase anywhere in the path (case ignored). Empty phrase: all of them.
 *   3. order:
 *        - first the ones where a whole segment of the path IS the phrase ("no" in "fild/no/directory/"),
 *          the more to the left that segment is the better
 *        - then the rest: the more to the left the phrase is found in the path the better
 *        - the same position: by path
 */

use std::collections::BTreeSet;

use crate::json;
use crate::snippet::Snippet;

// all directories of the given snippets: relative to the snippets dir, distinct, sorted, each ends with "/"
fn all(snippets: &[&Snippet]) -> BTreeSet<String> {
    let mut dirs: BTreeSet<String> = BTreeSet::new();

    for snippet in snippets {
        let mut segments: Vec<&str> = snippet.path.split('/').collect();

        // the file name
        segments.pop();

        let mut dir = String::new();

        for segment in segments {
            dir.push_str(segment);
            dir.push('/');

            dirs.insert(dir.clone());
        }
    }

    dirs
}

/**
 * Where the phrase is in the directory: (group, position), smaller = better. None: not there.
 *   group 0 - a whole segment is the phrase, position = where that segment starts
 *   group 1 - the phrase is a part of the path, position = where it starts
 * Both `dir` and `phrase` lowercase.
 *
 *   rank("fild/no/directory/", "no") -> Some((0, 5))
 *   rank("node_js/test/", "no")      -> Some((1, 0))
 *   rank("abc/banano/", "no")        -> Some((1, 8))
 *   rank("css/", "no")               -> None
 */
fn rank(dir: &str, phrase: &str) -> Option<(usize, usize)> {
    let mut start = 0;

    for segment in dir.split('/') {
        if segment == phrase {
            return Some((0, start));
        }

        start += segment.len() + 1;
    }

    dir.find(phrase).map(|position| (1, position))
}

/**
 * Returns json of "list" (without the brackets): matching directories, the best first.
 * "/" around the phrase is ignored ("/no/" is "no"), "/" inside is fine: "node_js/te" finds "node_js/test/".
 */
pub fn run(snippets: &[&Snippet], query: &str) -> String {
    let phrase = query.trim().trim_matches('/').to_lowercase();

    // (group, position, path)
    let mut rows: Vec<(usize, usize, String)> = Vec::new();

    for dir in all(snippets) {
        if phrase.is_empty() {
            rows.push((0, 0, dir));
        } else if let Some((group, position)) = rank(&dir.to_lowercase(), &phrase) {
            rows.push((group, position, dir));
        }
    }

    rows.sort();

    rows.iter().map(|row| json::string(&row.2)).collect::<Vec<String>>().join(",")
}
