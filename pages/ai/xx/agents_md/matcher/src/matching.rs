/*
 * cmd "match": finds snippets in an md file (AGENTS.md, CLAUDE.md ...): how similar the found text is and where
 * it is. Full spec: MATCHER.md "Similarity", algorithms: ../TOOLS.md
 *
 *   matching::run(&snippets, &md_content, 50, &mut state.line_costs())
 *     -> {"snippet":"css.md","similarity":100,"similarity_start":5,"similarity_end":8,
 *         "description":"...","created":"...","tags":[]},{...}
 *        (json of the elements of "list", without the brackets)
 *
 * For every snippet: exact substring check of its body, otherwise Sellers on lines.
 */

use std::collections::HashMap;

use crate::json;
use crate::snippet::Snippet;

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

// classic levenshtein distance between two lines (two rows of the matrix in memory)
pub fn levenshtein(a: &[char], b: &[char]) -> usize {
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
 * levenshtein() which gives up as soon as the distance is known to be over `max`: None = over `max`,
 * Some(distance) = exactly what levenshtein() returns.
 *
 *   levenshtein_bounded(&kitten, &sitting, 3) -> Some(3)
 *   levenshtein_bounded(&kitten, &sitting, 2) -> None
 *
 * Why: line_cost() needs the exact distance only for similar lines (up to LINE_SAME_LIMIT), every other pair
 * costs 1 no matter how different it is. Sellers compares every line of a snippet with every line of the md file
 * and nearly all those pairs are unrelated lines, so computing their full distance was ~98% of the time of
 * cmd "projects" (profiled). The lowest value of a row never goes down in the next rows and the final distance is
 * not lower than it, so once a whole row is over `max` the result can't be within `max` anymore.
 *
 * `prev` and `cur` are the two rows of the matrix, given by the caller to not allocate them for every pair of lines.
 */
fn levenshtein_bounded(a: &[char], b: &[char], max: usize, prev: &mut Vec<usize>, cur: &mut Vec<usize>) -> Option<usize> {
    prev.clear();
    prev.extend(0..=b.len());

    cur.clear();
    cur.resize(b.len() + 1, 0);

    for i in 1..=a.len() {
        cur[0] = i;

        let mut lowest = i;

        for j in 1..=b.len() {
            let replace = prev[j - 1] + if a[i - 1] == b[j - 1] { 0 } else { 1 };
            let delete = prev[j] + 1;
            let insert = cur[j - 1] + 1;

            let value = replace.min(delete).min(insert);

            cur[j] = value;

            if value < lowest {
                lowest = value;
            }
        }

        if lowest > max {
            return None;
        }

        std::mem::swap(prev, cur);
    }

    let distance = prev[b.len()];

    if distance > max {
        None
    } else {
        Some(distance)
    }
}

/**
 * Cost of replacing line `a` with line `b`:
 *   0        - the same line
 *   0 .. 0.5 - similar lines: levenshtein / length of the longer one
 *   1        - different lines (see LINE_SAME_LIMIT)
 */
fn line_cost(a: &[char], b: &[char], prev: &mut Vec<usize>, cur: &mut Vec<usize>) -> f64 {
    if a == b {
        return 0.0;
    }

    let longer = a.len().max(b.len());
    let shorter = a.len().min(b.len());

    // cheap exit: difference of lengths alone is already over the limit, no need to run levenshtein
    if (longer - shorter) as f64 / longer as f64 > LINE_SAME_LIMIT {
        return 1.0;
    }

    // the highest distance which still is "the same line after edit", above it the cost is 1 anyway
    let max = (longer as f64 * LINE_SAME_LIMIT).floor() as usize;

    let distance = match levenshtein_bounded(a, b, max, prev, cur) {
        Some(distance) => distance,
        None => return 1.0,
    };

    let ratio = distance as f64 / longer as f64;

    if ratio > LINE_SAME_LIMIT {
        1.0
    } else {
        ratio
    }
}

/**
 * Memo of line_cost(): the cost of every pair of lines (line of a snippet, line of an md file) is computed once
 * for as long as this value lives.
 *
 *   let mut costs = LineCosts::new();
 *
 *   find_match(&snippet.body, &md_joined, &md_chars, &mut costs);       // pairs computed
 *   find_match(&snippet.body, &other_joined, &other_chars, &mut costs); // pairs already seen are taken from the memo
 *
 * Why: md files of projects are mostly built from the same snippets, so they are near copies of each other, and
 * cmd "projects" / "snippets" run every snippet against every one of them - the same pairs of lines again and again.
 * Meant to live for one request (one per call of Projects::status(), one per md file elsewhere): it is never
 * invalidated, only dropped, so it can't return anything else than line_cost() would.
 *
 * Since OPTIMISE.md "second look": cmd "projects", "project", "snippets", "match" and the check of cmd
 * "project_delete" don't create their own anymore, they all use the one kept in State (State::line_costs()), so it
 * lives as long as the process and a repeated request finds all its pairs computed. Still nothing to invalidate:
 * the cost is a pure function of the two texts, a changed md file / snippet = other lines = other pairs. The only
 * thing to watch is memory, see MAX_PAIRS and reset_when_big().
 *
 * Lines are interned (the same text = the same id), so a pair is looked up by two numbers, not by two texts.
 */
/**
 * Limit of memory of a memo which lives between requests: more pairs than this -> the whole memo is dropped
 * (reset_when_big()) and the next request computes what it needs again. One pair is ~17 bytes of the hash table,
 * which keeps up to 2x more room than pairs: 2 000 000 pairs = up to ~70 MB.
 */
const MAX_PAIRS: usize = 2_000_000;

pub struct LineCosts {
    // text of a line -> its id
    ids: HashMap<Vec<char>, u32>,

    // id -> text of the line
    lines: Vec<Vec<char>>,

    // (id of the line of the snippet, id of the line of the md file) -> line_cost()
    costs: HashMap<(u32, u32), f64>,

    // two rows of the matrix of levenshtein_bounded(), reused for all pairs of lines
    prev: Vec<usize>,
    cur: Vec<usize>,
}

impl LineCosts {
    pub fn new() -> LineCosts {
        LineCosts {
            ids: HashMap::new(),
            lines: Vec::new(),
            costs: HashMap::new(),
            prev: Vec::new(),
            cur: Vec::new(),
        }
    }

    // number of remembered pairs of lines
    pub fn pairs(&self) -> usize {
        self.costs.len()
    }

    /**
     * Drops everything when the memo is over MAX_PAIRS. Returns true when it did.
     * Only between requests (State::line_costs()), never in the middle of find_match(): ids of lines it works
     * with would point to nothing.
     */
    pub fn reset_when_big(&mut self) -> bool {
        if self.costs.len() <= MAX_PAIRS {
            return false;
        }

        *self = LineCosts::new();

        true
    }

    // id of the line: the same text always gets the same id
    fn id(&mut self, line: &[char]) -> u32 {
        if let Some(id) = self.ids.get(line) {
            return *id;
        }

        let id = self.lines.len() as u32;

        self.lines.push(line.to_vec());

        self.ids.insert(line.to_vec(), id);

        id
    }

    // line_cost() of two lines given by their ids
    fn cost(&mut self, a: u32, b: u32) -> f64 {
        // the same id = the same text
        if a == b {
            return 0.0;
        }

        if let Some(cost) = self.costs.get(&(a, b)) {
            return *cost;
        }

        let cost = line_cost(&self.lines[a as usize], &self.lines[b as usize], &mut self.prev, &mut self.cur);

        self.costs.insert((a, b), cost);

        cost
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
 *   costs         - memo of costs of pairs of lines (LineCosts above), `&mut LineCosts::new()` when there is
 *                   nothing to share it with
 */
pub fn find_match(
    snippet_lines: &[String],
    md_joined: &str,
    md_chars: &[Vec<char>],
    costs: &mut LineCosts,
) -> (usize, Option<(usize, usize)>) {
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

    // lines as ids of the memo
    let p_ids: Vec<u32> = p.iter().map(|l| costs.id(l)).collect();
    let md_ids: Vec<u32> = md_chars.iter().map(|l| costs.id(l)).collect();

    // cost[(i - 1) * n + (j - 1)] = cost of replacing line i of the snippet with line j of the md file
    let mut cost = vec![0.0f64; m * n];

    // d[i * w + j], first row stays 0: the match can start at any line of the md file for free
    let mut d = vec![0.0f64; (m + 1) * w];

    for i in 1..=m {
        d[i * w] = i as f64;

        for j in 1..=n {
            let c = costs.cost(p_ids[i - 1], md_ids[j - 1]);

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

/**
 * Matches every given snippet against the md file and returns json of "list" (without the brackets),
 * one element per snippet, in the given order.
 *
 * costs: memo of costs of pairs of lines (LineCosts), the one of State: `&mut state.line_costs()`
 */
pub fn run(snippets: &[&Snippet], md_content: &str, min_similarity: usize, costs: &mut LineCosts) -> String {
    let md_lines: Vec<&str> = md_content.lines().collect();
    let md_joined = md_lines.join("\n");
    let md_chars: Vec<Vec<char>> = md_lines.iter().map(|l| l.trim_end().chars().collect()).collect();

    let mut items: Vec<String> = Vec::new();

    for snippet in snippets {
        let (similarity, range) = find_match(&snippet.body, &md_joined, &md_chars, costs);

        // below min_similarity the snippet is "not found": positions are null, similarity stays
        let found = if similarity >= min_similarity { range } else { None };

        items.push(format!(
            "{{\"snippet\":{},\"similarity\":{},\"similarity_start\":{},\"similarity_end\":{},\"description\":{},\"created\":{},\"tags\":{}}}",
            json::string(&snippet.path),
            similarity,
            json::number(found.map(|r| r.0)),
            json::number(found.map(|r| r.1)),
            json::optional_string(&snippet.meta.description),
            json::optional_string(&snippet.meta.created),
            json::string_list(&snippet.meta.tags),
        ));
    }

    items.join(",")
}

// default "min_similarity" of cmd "match": below it a match has no position (MATCHER.md "Not found")
pub const DEFAULT_MIN_SIMILARITY: usize = 50;

/**
 * Paths of the snippets which are "matching" the md file - the same rule as "Matching snippets" of the UI
 * (../ui/MdFileSnippets.tsx): position found (with the default min_similarity) and similarity >= threshold.
 * Used by cmd "projects" (projects.rs).
 *
 *   matching::matching(&state.snippets(), &md_content, 77, &mut costs) -> ["css/nesting.md", "node_js/strip.md"]
 *
 * With the range of lines of each match (1-based, inclusive, similarity_start - similarity_end) - to tell which
 * matching snippets overlap each other (projects.rs, MATCHER.md "Overlapping snippets"):
 *
 *   matching::matching_ranges(&state.snippets(), &md_content, 77, &mut costs) -> [("css/nesting.md", (12, 20)), ...]
 *
 * costs: memo shared by all md files of one request (LineCosts)
 */
#[allow(dead_code)]
pub fn matching(snippets: &[&Snippet], md_content: &str, threshold: usize, costs: &mut LineCosts) -> Vec<String> {
    matching_ranges(snippets, md_content, threshold, costs).into_iter().map(|(path, _)| path).collect()
}

// see matching() above
pub fn matching_ranges(
    snippets: &[&Snippet],
    md_content: &str,
    threshold: usize,
    costs: &mut LineCosts,
) -> Vec<(String, (usize, usize))> {
    let md_lines: Vec<&str> = md_content.lines().collect();
    let md_joined = md_lines.join("\n");
    let md_chars: Vec<Vec<char>> = md_lines.iter().map(|l| l.trim_end().chars().collect()).collect();

    let min = threshold.max(DEFAULT_MIN_SIMILARITY);

    snippets
        .iter()
        .filter_map(|snippet| {
            let (similarity, range) = find_match(&snippet.body, &md_joined, &md_chars, costs);

            match range {
                Some(range) if similarity >= min => Some((snippet.path.clone(), range)),
                _ => None,
            }
        })
        .collect()
}

/**
 * Only the number: similarity (0-100, 100 = exact substring) of every given snippet in the md file, in the given
 * order. No thresholds, no positions - for "is this snippet exactly in that md file" (projects.rs snippets_status(),
 * MATCHER.md "Snippets in sync").
 *
 *   matching::similarities(&listed, &md_content, &mut costs) -> [("css/nesting.md", 100), ("node_js/strip.md", 83)]
 */
pub fn similarities(snippets: &[&Snippet], md_content: &str, costs: &mut LineCosts) -> Vec<(String, usize)> {
    let md_lines: Vec<&str> = md_content.lines().collect();
    let md_joined = md_lines.join("\n");
    let md_chars: Vec<Vec<char>> = md_lines.iter().map(|l| l.trim_end().chars().collect()).collect();

    snippets
        .iter()
        .map(|snippet| (snippet.path.clone(), find_match(&snippet.body, &md_joined, &md_chars, costs).0))
        .collect()
}

// lines of a text the way the body of a snippet is kept: without empty lines at the beginning and at the end
pub fn body_lines(text: &str) -> Vec<String> {
    let lines: Vec<&str> = text.lines().collect();

    let start = lines.iter().position(|l| !l.trim().is_empty()).unwrap_or(lines.len());
    let end = lines.iter().rposition(|l| !l.trim().is_empty()).map(|i| i + 1).unwrap_or(start);

    lines[start..end].iter().map(|l| l.to_string()).collect()
}

// similarity (0-100) of `snippet` looked for in `md` - one direction of compare() below
fn similarity_in(snippet: &[String], md: &[String]) -> usize {
    // nothing to look for / nowhere to look (find_match needs at least one line on both sides)
    if snippet.is_empty() || md.is_empty() {
        return 0;
    }

    let md_joined = md.join("\n");
    let md_chars: Vec<Vec<char>> = md.iter().map(|l| l.trim_end().chars().collect()).collect();

    find_match(snippet, &md_joined, &md_chars, &mut LineCosts::new()).0
}

/**
 * cmd "compare": how much a text changed, measured with the very same algorithm which finds snippets in md files
 * (find_match() above: exact substring = 100, otherwise Sellers on lines). No snippets, no files - only two texts
 * (body of a snippet when its editor was opened and the body now, MATCHER.md "compare").
 *
 *   matching::compare("a\nb\nc\nd", "a\nb") -> (50, 100, 50)
 *
 * Returns (similarity, new_in_old, old_in_new):
 *   new_in_old - the new text as a snippet looked for in the old text (as md file). It is the similarity an md
 *                file which still has the old text will get once the new text is saved as the snippet.
 *                Only removing whole lines from the beginning / end leaves it 100 (still an exact substring).
 *   old_in_new - the other direction: the old text looked for in the new one. Only adding lines leaves it 100.
 *   similarity - the lower of the two: 100 only when nothing changed
 *
 * Both texts are compared like bodies of snippets: empty lines at the beginning and at the end don't count.
 */
pub fn compare(old: &str, new: &str) -> (usize, usize, usize) {
    let old_lines = body_lines(old);
    let new_lines = body_lines(new);

    // also two empty texts
    if old_lines == new_lines {
        return (100, 100, 100);
    }

    let new_in_old = similarity_in(&new_lines, &old_lines);
    let old_in_new = similarity_in(&old_lines, &new_lines);

    (new_in_old.min(old_in_new), new_in_old, old_in_new)
}
