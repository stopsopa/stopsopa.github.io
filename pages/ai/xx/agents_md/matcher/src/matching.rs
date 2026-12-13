/*
 * cmd "match": finds snippets in an md file (AGENTS.md, CLAUDE.md ...): how similar the found text is and where
 * it is. Full spec: MATCHER.md "Similarity", "Chunks", algorithms: ../TOOLS.md
 *
 *   matching::run(&snippets, &md_content, 50, 50)
 *     -> {"snippet":"css.md","similarity":100,"similarity_start":5,"similarity_end":8,"md_section_start":5,
 *         "md_section_end":10,"description":"...","created":"...","tags":[]},{...}
 *        (json of the elements of "list", without the brackets)
 *
 * For every snippet: exact substring check of its body, otherwise Sellers on lines.
 * Then chunks of the md file the match belongs to.
 */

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
pub fn find_match(snippet_lines: &[String], md_joined: &str, md_chars: &[Vec<char>]) -> (usize, Option<(usize, usize)>) {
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
 * Text before the first header is a chunk too. "#" inside fenced code blocks (``` or ~~~, 3 or more) is not a header.
 * Returns list of (first line, last line), 1-based inclusive, covering the whole file.
 */
fn find_chunks(md_lines: &[&str]) -> Vec<(usize, usize)> {
    let mut starts: Vec<usize> = vec![1];

    /*
     * (character, length) of the fence we are inside of. Like in CommonMark a block is closed only by a line
     * with the same character, at least as many of them as in the opening fence, and nothing else:
     * a block opened with ```` is not closed by ``` (that is how ``` is shown inside of a code block),
     * a block opened with ``` is not closed by ~~~.
     */
    let mut fence: Option<(char, usize)> = None;

    for (index, line) in md_lines.iter().enumerate() {
        let trimmed = line.trim_start();

        // length of the run of ` or ~ the line starts with
        let run = |c: char| trimmed.chars().take_while(|x| *x == c).count();

        match fence {
            Some((c, length)) => {
                let count = run(c);

                // c is ascii, so count is also the number of bytes
                if count >= length && trimmed[count..].trim().is_empty() {
                    fence = None;
                }
            }
            None => {
                if run('`') >= 3 {
                    fence = Some(('`', run('`')));
                } else if run('~') >= 3 {
                    fence = Some(('~', run('~')));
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

/**
 * Matches every given snippet against the md file and returns json of "list" (without the brackets),
 * one element per snippet, in the given order.
 */
pub fn run(snippets: &[&Snippet], md_content: &str, min_similarity: usize, min_section_coverage: usize) -> String {
    let md_lines: Vec<&str> = md_content.lines().collect();
    let md_joined = md_lines.join("\n");
    let md_chars: Vec<Vec<char>> = md_lines.iter().map(|l| l.trim_end().chars().collect()).collect();

    let chunks = find_chunks(&md_lines);

    let mut items: Vec<String> = Vec::new();

    for snippet in snippets {
        let (similarity, range) = find_match(&snippet.body, &md_joined, &md_chars);

        // below min_similarity the snippet is "not found": positions are null, similarity stays
        let found = if similarity >= min_similarity { range } else { None };

        let section = match found {
            Some((start, end)) => section_range(&chunks, start, end, min_section_coverage),
            None => None,
        };

        items.push(format!(
            "{{\"snippet\":{},\"similarity\":{},\"similarity_start\":{},\"similarity_end\":{},\"md_section_start\":{},\"md_section_end\":{},\"description\":{},\"created\":{},\"tags\":{}}}",
            json::string(&snippet.path),
            similarity,
            json::number(found.map(|r| r.0)),
            json::number(found.map(|r| r.1)),
            json::number(section.map(|r| r.0)),
            json::number(section.map(|r| r.1)),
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
 *   matching::matching(&state.snippets(), &md_content, 77) -> ["css/nesting.md", "node_js/strip.md"]
 *
 * With the range of lines of each match (1-based, inclusive, similarity_start - similarity_end) - to tell which
 * matching snippets overlap each other (projects.rs, MATCHER.md "Overlapping snippets"):
 *
 *   matching::matching_ranges(&state.snippets(), &md_content, 77) -> [("css/nesting.md", (12, 20)), ...]
 */
#[allow(dead_code)]
pub fn matching(snippets: &[&Snippet], md_content: &str, threshold: usize) -> Vec<String> {
    matching_ranges(snippets, md_content, threshold).into_iter().map(|(path, _)| path).collect()
}

// see matching() above
pub fn matching_ranges(snippets: &[&Snippet], md_content: &str, threshold: usize) -> Vec<(String, (usize, usize))> {
    let md_lines: Vec<&str> = md_content.lines().collect();
    let md_joined = md_lines.join("\n");
    let md_chars: Vec<Vec<char>> = md_lines.iter().map(|l| l.trim_end().chars().collect()).collect();

    let min = threshold.max(DEFAULT_MIN_SIMILARITY);

    snippets
        .iter()
        .filter_map(|snippet| {
            let (similarity, range) = find_match(&snippet.body, &md_joined, &md_chars);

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
 *   matching::similarities(&listed, &md_content) -> [("css/nesting.md", 100), ("node_js/strip.md", 83)]
 */
pub fn similarities(snippets: &[&Snippet], md_content: &str) -> Vec<(String, usize)> {
    let md_lines: Vec<&str> = md_content.lines().collect();
    let md_joined = md_lines.join("\n");
    let md_chars: Vec<Vec<char>> = md_lines.iter().map(|l| l.trim_end().chars().collect()).collect();

    snippets
        .iter()
        .map(|snippet| (snippet.path.clone(), find_match(&snippet.body, &md_joined, &md_chars).0))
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

    find_match(snippet, &md_joined, &md_chars).0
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
