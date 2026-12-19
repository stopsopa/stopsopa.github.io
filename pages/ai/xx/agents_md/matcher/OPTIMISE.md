# Optimisation of matcher: track of what was measured, changed and why

Notes for future troubleshooting of "it is slow". Algorithm itself: [MATCHER.md](MATCHER.md) "Similarity" and
[../TOOLS.md](../TOOLS.md). Here only: how to find what is slow, what was already done, what was not and why.

# How to profile

No special build and no code changes are needed, the release binary keeps names of functions.

1. Is it matcher at all? Compare the endpoint with and without the part which asks matcher:

   ```sh
   U="https://${LOCAL_HOSTS}:${NODE_API_PORT_HTTPS}/agents_md/project/list"

   curl -sk -o /dev/null -w "total=%{time_total}s\n" "${U}"
   curl -sk -o /dev/null -w "total=%{time_total}s\n" "${U}?sync=1"
   ```

   The first one doesn't talk to matcher (only json files of projects read by express), the second one does
   (cmd `projects`). Big difference = time is in matcher.

2. Where in matcher: sample stacks of the running process (macOS `sample`) while requests are going:

   ```sh
   PID="$(pgrep -f "target/release/matcher --flag" | head -1)"

   (for i in 1 2 3; do curl -sk -o /dev/null "${U}?sync=1"; done) &

   sample "${PID}" 5 1 -file /tmp/sample.txt

   wait

   grep -n "Sort by top of stack" -A 20 /tmp/sample.txt
   ```

   Section "Sort by top of stack" lists functions by number of samples. Lines with the very same high number
   (`__accept`, `__semwait_signal`, `mach_msg2_trap` ...) are idle threads waiting, ignore them.
   Small functions are inlined in release mode: after the changes below `levenshtein_bounded()` and `line_cost()`
   are reported as `find_match`.

3. After a change: compile (`compile.sh`), stop the running process so the new binary is used
   (`POST /agents_md/matcher/stop`, or wait `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC`), measure again and **compare the
   answer with the one from before the change** (save both with `curl -o`, then `cmp`). The first request after
   a stop also pays for the start of the process, don't count it.
   A different answer doesn't have to be a bug: md files of projects are live files, check with `diff` of
   `jq -S .` what has changed (it happened here: `AGENTS.md` was edited between two measurements).

# 2026-12-19: `GET /agents_md/project/list?sync=1` slow (tab "Projects")

## Measured

- data: 18 snippets, 11 projects, each with `AGENTS.md` (266 - 787 lines) and `CLAUDE.md` (1 line)
- without `?sync=1`: 0.04s, with it: 1.75 - 1.97s. So express is innocent, all of it is cmd `projects`
- `sample`: ~98% of the samples of the working thread (3963 of ~4050) in `matching::levenshtein`.
  Reading files and building json: nothing

## Why

`Projects::status()` (`src/projects.rs`) runs **every snippet of the library against every md file of every
project** (it has to: a snippet which is in the md file but not listed is "extra").
A snippet which is an exact substring of the md file is cheap (one substring search). Every other one - and most
of the snippets are not in a given md file at all - goes to Sellers on lines (`find_match()` of `src/matching.rs`),
which needs `line_cost()` of every pair (line of the snippet, line of the md file), and that is a char level
levenshtein of two lines. Nothing was remembered, so:

    projects x md files x snippets not exactly there x lines of the snippet x lines of the md file x levenshtein

on one thread, again on every request.

## Done

Both changes return exactly what the code before returned, they only skip work.

| change | where | 1.75s -> |
| --- | --- | --- |
| levenshtein of two lines stops when the distance is over the limit | `levenshtein_bounded()` in `src/matching.rs` | 1.63s |
| cost of a pair of lines computed once per request | `LineCosts` in `src/matching.rs` | 0.71s |

1. **`levenshtein_bounded()`**: `line_cost()` needs the exact distance only for similar lines (up to
   `LINE_SAME_LIMIT` = 0.5 of the longer line), every other pair costs `1` no matter how different. So the
   computation stops when a whole row of the matrix is over that limit (the lowest value of a row never goes down in
   the next rows). **Small gain (~7%)**, much less than expected: two unrelated lines need about 70% of the rows
   before the whole row is over half of the length. The two rows of the matrix are also not allocated per pair
   anymore. `levenshtein()` (full distance) stays, `src/search.rs` uses it.

2. **`LineCosts`**: memo of `line_cost()` by pair of lines. Lines are interned (the same text = the same number), so
   a pair is looked up by two numbers. This is where the gain is, because md files of projects are built from the
   same snippets = they are near copies of each other, the same pairs of lines came again and again.
   - lifetime: **one request**. One memo for all md files in `Projects::status()`, `Projects::snippets_status()`,
     `Projects::remaining()`, `project_sync()` of `src/propagate.rs` and `matching::run()` (cmd `match`). Places with
     a single `find_match()` pass `&mut LineCosts::new()`
   - it is never invalidated, only dropped at the end of the request - nothing can get stale. Don't move it to
     `State` to "keep it longer" without thinking about memory: it grows with every new pair of lines
   - `find_match()`, `matching_ranges()`, `similarities()`, `md_sync()` got the memo as the last argument

After both: profile still points to levenshtein (inlined into `find_match`), now only of pairs of lines seen for
the first time in the request. Hashing of the memo is ~4% of the samples.

## Not done, and why

- **cache between requests** (result per md file content + snippet body + threshold, kept in memory of matcher):
  the biggest possible gain for a repeated request (~0 ms, only changed files computed again), but it is the only
  idea with a state to invalidate (md file, snippet or `similarity_threshold_percentage` changed) = room for stale
  answers. **The next step if 0.7s is still too slow.**
- **faster levenshtein per pair** (bit-parallel Myers, or a cheap lower bound of the distance before running it,
  e.g. difference of counts of characters): attacks exactly what is left in the profile. More code, has to keep the
  results identical.
- **threads per md file**: divides the time by number of cores, but hides the cost instead of removing it, and the
  memo would have to be shared or split between threads.
- **second pass in `Projects::status()`**: every md file is matched twice - `md_sync()` runs all snippets for
  missing / extra / conflicts and throws similarities away, then `matching::similarities()` runs the listed ones
  again only to get those numbers for `stale`. Gain close to zero: an exact snippet (100) costs one substring
  search the second time, only a stale one repeats Sellers and its costs of lines are already in the memo.
  Removing it means `md_sync()` returning similarities, which touches `src/propagate.rs` too. Not worth it.
- **prefilter** from ../TOOLS.md "Performance notes" (snippet with no line present in the md file = "not found"
  without Sellers): not tried. Careful: Sellers also gives the similarity number which is shown in the UI, the
  prefilter can only be used where the number doesn't matter (below `min_similarity` / threshold).

## State of tests at that moment

`test.sh` stops on the first failing test file, so the rest was run one by one
(`MATCHER=.../target/release/matcher /bin/bash tests/NNN/test.sh`). 10 of 12 test files pass. Two cases fail and
both look not related to this change (**not verified with the binary from before the change**):

- `tests/008` "state in memory after the move: only the new path is known": expects `"projects":0` for
  `other/two.md`, gets `1`. Project `github.com:a__lists.git` of that test lists it in `CLAUDE.md`, so the
  expectation looks older than "in how many projects a snippet is used" of cmd `search`
- `tests/013` "dry run: snippets which are still in md files": the expected text is not a valid json
  (`"remaining":["md_file":"AGENTS.md"]`), the result is `"remaining":[{"md_file":"AGENTS.md","snippets":["one.md"]}]`
