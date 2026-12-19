# Finding a section inside a bigger \*.md file (fuzzy substring search)

## Problem

- there is a library of sections, each one is a separate file (a "section" = just a string)
- there is a target file (AGENTS.md, CLAUDE.md or any other file) = one big string
- for every section from the library we want to know:
  - is it in the target file: `100%` when the exact substring was found, lower number when only a similar string was found
  - where the best match starts and where it ends in the target file

Plain Levenshtein is not enough: it compares two whole strings, and the target file has always a lot of other
content around the section.

Name of the problem in literature: **approximate (fuzzy) substring matching**, also **semi-global alignment** or
**"fitting" alignment**.

## Algorithms

| algorithm                                        | what it does                                                                                  | notes                                                                                                             |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Sellers** (1980)                               | Levenshtein where the match may start and end anywhere in the big text for free               | closest fit to our problem, details below                                                                         |
| **Smith-Waterman**                               | local alignment: finds the best matching pair of regions in both strings                      | from bioinformatics; may match only a part of the section; score is not a distance, harder to turn into a percent |
| **Bitap / Wu-Manber** (agrep)                    | the same result as Sellers, computed with bit operations                                      | very fast, but many implementations limit the pattern to 32/64 chars (e.g. `match_main` in diff-match-patch)      |
| **Myers bit-vector**                             | bit-parallel Sellers without the short pattern limit                                          | what fast libraries use internally (e.g. edlib, "infix" mode); works on single characters with unit costs only    |
| **Seed-and-extend** (BLAST style)                | finds exact matching lines / n-grams as anchors, then runs precise alignment only around them | optimisation, worth it only for big inputs                                                                        |
| **Shingling / winnowing** (n-gram Jaccard, MOSS) | fingerprints of the text, says if something similar is present and roughly where              | cheap, no exact boundaries on its own; good as a prefilter                                                        |

## How Sellers works

Standard Levenshtein matrix (section = rows, target file = columns) with two changes:

1. **free start**: the first row is all zeros instead of `0,1,2,3...` - the match can begin anywhere in the file
2. **free end**: take the minimum of the last row instead of the bottom-right cell - that column is where the match ends

Then:

3. **start position**: trace back from that cell to the first row (or run the same on reversed strings)
4. **similarity**: `1 - distance / section.length`

Cost: `O(section length * file length)` time.

## Chosen approach for our tool: Sellers on lines, with fuzzy cost of a line

Why this one:

- gives exactly what we need: one distance (easy to turn into a percent) + start and end of the match
- the whole section is matched (Smith-Waterman could be happy with a fragment of it)
- no limit of the section length (bitap has it)
- working on lines instead of characters makes the matrix tiny, so a huge library of sections is not a problem,
  and the range comes out directly as line numbers
- sections in \*.md files are naturally edited line by line (line added, removed, changed)

Steps for one section against one target file:

1. **exact check**: `file.indexOf(section)`. Found -> `100%`, range known, done. Most sections will end here.
2. **split** both strings into lines. Keep the char offset of every line of the target file (needed to return the range
   in characters too). Compare lines after a light normalisation (trim trailing whitespace).
3. **Sellers on lines**:
   - first row = zeros (free start)
   - cost of insert / delete of a line = `1`
   - cost of replacing line A with line B = `levenshtein(A, B) / max(A.length, B.length)` (so `0` = the same line,
     `1` = completely different). This way a typo fixed in one line costs almost nothing, and not a whole line.
   - minimum of the last row = distance and the end line of the match
4. **traceback** to the first row = start line of the match
5. **percent**: `max(0, 1 - distance / number of lines in the section) * 100`
6. convert start / end line to char offsets

Rules for the result:

- `100%` is reserved for the exact substring from step 1. When step 3 returns distance `0` (difference only in
  whitespace removed by normalisation) report it as `99.99%`, not `100%`.
- Sellers always returns _some_ best match, even for a section which is not in the file at all. So the tool needs
  a threshold (to be tuned, start with something like `50%`): below it the section is reported as "not found"
  and the range should be ignored.

## Output of the tool

List of all sections from the library, for each:

| field       | meaning                                                    |
| ----------- | ---------------------------------------------------------- |
| section     | path to the file of the section                            |
| percent     | `100` = exact substring, lower = similar string was found  |
| start / end | range of the best match in the target file (lines + chars) |

## Performance notes (only if it gets slow)

- equal lines -> cost `0` without running Levenshtein; cache the cost per pair of lines
  (done: `LineCosts` of `matcher/src/matching.rs`, one memo for all md files of a request - md files of projects are
  near copies of each other, so the same pairs of lines repeat)
- Levenshtein of two lines stops as soon as the distance is over the limit above which the cost is `1` anyway
  (done: `levenshtein_bounded()` of `matcher/src/matching.rs`)
- prefilter (shingling idea): hash every line of the target file once into a `Set`; a section with no line
  (or only very few) present in that set can be reported as "not found" without running Sellers
- only two rows of the matrix are needed for the distance, the full matrix (or a second pass on reversed input)
  only for the traceback
