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

| change                                                             | where                                        | 1.75s -> |
| ------------------------------------------------------------------ | -------------------------------------------- | -------- |
| levenshtein of two lines stops when the distance is over the limit | `levenshtein_bounded()` in `src/matching.rs` | 1.63s    |
| cost of a pair of lines computed once per request                  | `LineCosts` in `src/matching.rs`             | 0.71s    |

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

# 2026-12-19 (second look): still 0.67 - 0.77s, why

Nothing was changed in the code here, only measured. Everything is in sync (11 projects, 22 md files, no
missing / extra / conflicts, threshold 50) and it still costs the same on every request.

## Measured

- without `?sync=1`: 0.01s, with it: 0.67 - 0.77s (two outliers ~1s). Still all of it in matcher
- `sample` during 6 requests: ~95% of the samples of the working thread in `find_match` (2975 of ~3150),
  per request ~590 of ~620 in one group of offsets (`find_match + 1792, 1704 ...`) = one tight loop = the inlined
  `levenshtein_bounded()`. The rest of `find_match` (Sellers matrix, traceback): ~30 samples = ~5%.
  Hashing of the memo: ~4% (`Sip13` 76 + `hash_one` 58). Substring search: ~1%. Reading files: nothing
- one project at a time (`GET /agents_md/project/sync?name=...`, the same code, memo of one project only):

  | project                                      | time              |
  | -------------------------------------------- | ----------------- |
  | 7 small ones (`AGENTS.md` ~300 lines)        | 0.19 - 0.23s each |
  | `telazekah-machines`, `tools-old`            | 0.25 - 0.28s      |
  | `~~claude`                                   | 0.41s             |
  | `stopsopa.github.io` (`AGENTS.md` 752 lines) | **0.64s**         |
  | sum of all 11                                | 2.98s             |
  | all 11 in one request                        | 0.67 - 0.77s      |

## What it says

1. **The memo works and is the reason it is not 3s**: 2.98s separately, ~0.7s together.
2. **What is left is only "first time seen" pairs of lines, and nearly all of them come from one md file**:
   `stopsopa.github.io` alone (0.64s) costs as much as the whole list. Its `AGENTS.md` is the longest and mostly
   own text, not built from snippets, so its lines are not in the memo after the other projects. The other 10
   projects together add ~0.1s.
3. **A project in sync is not cheap**: 0.19s is the floor for one small project. "In sync" only means that the
   listed snippets are exact substrings (cheap). Every snippet of the library which is **not** in the md file (the
   majority, e.g. `context-logger.md` 211 lines, `grug.md` 73 lines) still goes through Sellers against every line of
   the md file, only to find out it is not there ("extra" check).
4. So the cost of a request is: (unique lines of snippets not exactly in the file) x (unique lines of all md files)
   x one levenshtein, **and the memo which holds the result is thrown away at the end of every request**. The
   next request computes the very same pairs again. That is the answer to "why still slow".

## What to do, in order of gain / risk

1. **Keep `LineCosts` between requests** (in `State`, given to `Projects::status()` & co. instead of
   `LineCosts::new()`). Expected for every request except the first one after the start: ~0.7s -> ~0.05s
   (what is left: Sellers ~5% + hashing ~4% + reading files; estimate from the profile, not measured).
   - **nothing to invalidate**: cost of a pair is a pure function of two texts of lines. A changed md file or
     snippet = new lines = new ids = new pairs, old ones are just not asked for anymore. It is not the "cache
     between requests" of "Not done" above (that one remembers results per md file and can get stale), the warning
     in "Done" point 2 is only about memory
   - memory: grows with every new pair. Limit it: over N pairs -> drop the whole memo (the next request pays the
     full price once). Rough estimate for the data of today: 200k - 600k pairs, ~5 - 15 MB (from 0.6s / ~1 - 3 µs
     per pair, **not counted**)
   - the first request after the start of the process (and after `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC`) stays 0.7s
   - while there: `HashMap` with the default `SipHash` for keys `(u32, u32)` is the 4% - a cheaper hasher or one
     `u64` key makes the leftover smaller
2. **Reject unrelated pairs before levenshtein** - helps also the first request, results stay identical.
   Levenshtein is never lower than the difference of counts of characters of the two lines (for every character:
   how many more one line has; the bigger of the two sums). Counts per line are computed once (lines are interned
   already), then a pair costs one pass over the counts instead of a matrix of length x length. Over
   `max` -> cost `1` without the matrix. Most of the pairs are unrelated lines, the gain depends on how many of
   them it catches - **to measure**.
3. **Bit-parallel levenshtein (Myers)** for the pairs which got through point 2: a row of the matrix in one or two
   `u64` instead of a loop over the line. More code, the same result.
4. **Don't run Sellers for a snippet which obviously is not in the md file** (the refined "prefilter" of
   "Not done"): a line of the snippet with no line in the md file which could cost below `1` (by lengths + counts
   of point 2) costs at least `1`. More such lines than `lines of the snippet x (100 - threshold) / 100` ->
   the similarity is below the threshold -> "not there" without the matrix. Usable only in `matching_ranges()` /
   `md_sync()` (they need "over the threshold or not"), not in `similarities()` and cmd `match` (they show the number).
5. **Result per md file kept between requests** (key: content of the md file + generation of the library +
   threshold): ~0 for a file which didn't change. After point 1 it saves only the last ~0.05s, not worth the
   state.

## Done: point 1, `LineCosts` kept between requests

|                                                                       | before       | after              |
| --------------------------------------------------------------------- | ------------ | ------------------ |
| `project/list?sync=1`, every request except the first after the start | 0.67 - 0.77s | **0.044 - 0.047s** |
| `project/sync?name=...stopsopa.github.io.git`                         | 0.64s        | 0.017s             |
| first request after the start of the process (start + empty memo)     | -            | 1.5s               |

The answer is byte for byte the same as before the change (`cmp`). Memory of the process after it: 19 MB (rss).

- the memo is a private field of `State` (`src/state.rs`), taken with **`state.line_costs()`**, once per request
- who uses it: cmd `projects`, `project`, `snippets`, `match`, and the check of `project_delete`
  (`Projects::status()`, `snippets_status()`, `remaining()`, `matching::run()` got it as the last argument)
- who doesn't (still `LineCosts::new()`): `propagate.rs` (`project_sync()`, `locate_fuzzy()`), `add_snippet.rs`,
  `matching::compare()` - they write files / run once after a save, not on every look at a tab. To give it to them:
  one more argument of `propagate::update_md_file()`
- memory: `state.line_costs()` drops the whole memo when it has more than `MAX_PAIRS` (2 000 000, up to ~70 MB) pairs
  and writes it to the log of matcher. Checked only there = between requests, never in the middle of `find_match()`
- `RefCell`, not `&mut State`: handlers which only read the state have to add pairs. `State` is behind the mutex
  of the server, so one request at a time. Calling `state.line_costs()` twice in one expression = panic
  (second borrow) - take it once
- hasher of the memo: not touched
- tests: the same 10 of 12 test files pass, `tests/008` and `tests/013` fail as before (see the end of this file)

Outside of matcher, **not checked** (ui was not read): the tab "Projects" could show the list from the request
without `?sync=1` (0.01s) at once and fill the "in sync" columns when the second one answers. Doesn't make
anything faster, only not blocking.

## State of tests at that moment

`test.sh` stops on the first failing test file, so the rest was run one by one
(`MATCHER=.../target/release/matcher /bin/bash tests/NNN/test.sh`). 10 of 12 test files pass. Two cases fail and
both look not related to this change (**not verified with the binary from before the change**):

- `tests/008` "state in memory after the move: only the new path is known": expects `"projects":0` for
  `other/two.md`, gets `1`. Project `github.com:a__lists.git` of that test lists it in `CLAUDE.md`, so the
  expectation looks older than "in how many projects a snippet is used" of cmd `search`
- `tests/013` "dry run: snippets which are still in md files": the expected text is not a valid json
  (`"remaining":["md_file":"AGENTS.md"]`), the result is `"remaining":[{"md_file":"AGENTS.md","snippets":["one.md"]}]`
