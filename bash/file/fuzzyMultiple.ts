/**
 * Interactive multiple choice picker (checkboxes) with fuzzy search, for shell scripts.
 * Sibling of bash/prompt/checkbox.sh - the same arguments, format of the list, look, keys and exit codes,
 * plus search: just start typing to narrow the list down. Good for long lists (files, branches...).
 * For single choice see bash/file/fuzzy.ts. Engine of both is in bash/file/fuzzyCore.ts.
 *
 * Runs with native type stripping of node.js, no flags needed:
 *   NODE_OPTIONS= node bash/file/fuzzyMultiple.ts --list <(...)
 *
 * Selected values are printed to stdout, one per line, in the order of the list.
 * Nothing selected -> nothing printed, exit code 0.
 *
 * List of options is provided with (required):
 *
 *   --list <file>  - usually with process substitution: --list <(printf 'a: one\nb: two\n')
 *                    (bash replaces <(...) with path like /dev/fd/63, so normal file works too).
 *                    NOTICE: <(...) is syntax of bash / zsh, will not work in script executed by plain sh.
 *
 * The list is NOT accepted through stdin on purpose: stdin has to stay free,
 * because it is used to detect if there is somebody to ask (is it a terminal).
 *
 * Format of the list - one option per line:
 *
 *   value:comment
 *
 *   - everything before the FIRST colon is the value - printed to stdout "as is" (no trimming) when selected
 *   - everything after the first colon is a comment - shown in the menu and searched, never returned
 *   - value or comment (or both) might be empty
 *   - blank lines are ignored
 *   - line without colon: whole line is the value (shown as is, returned as is), there is no comment
 *   - colon is the default delimiter, other one can be set with env var PROMPT_DELIMITER
 *     (any string, also longer than 1 character), then only that one splits and colons are just part of the text
 *   - PROMPT_DELIMITER="" (defined but empty) switches splitting off: every line is a value as a whole, no comments.
 *     Use it for lists of paths, urls and so on, where colon might be part of the value.
 *   - the same value in more than 1 line -> error (exit code 1), message lists duplicated values
 *   - no options at all                  -> error (exit code 1)
 *
 * Search:
 *   - type to search, the list is narrowed down and sorted on every key, cursor jumps to the best match
 *   - space separates words: every word has to be found (in value or in comment), order doesn't matter
 *   - case insensitive
 *   - fuzzy: word not found as it is still matches when its characters are found in the same order
 *     with other characters between them ("rdo" finds "radio")
 *   - what was found is shown in reverse colors (in the current row, which is whole in reverse colors,
 *     found characters are switched back to normal ones - they stand out both ways)
 *   - sorting, first rule which differs decides:
 *       1. rows where all words were found as they are, above rows found only in the fuzzy way
 *       2. found in value AND in comment, above found only in value, above found only in comment
 *       3. more occurrences is higher (occurrence in value counts as 3 occurrences in comment)
 *       4. value starting with the first word is higher
 *       5. order of the list
 *   - backspace deletes last character, ctrl+w last word, ctrl+u clears the search
 *   - search line shows counter: (matching / all)
 *   - selection survives changes of the search: rows hidden by the search stay selected
 *
 * Behaviour:
 *   - nothing is selected at the beginning, unless --preselected <file> is given:
 *     every line of that file (as is, usually --preselected <(printf 'a\nc\n')) is a value of the option
 *     which is selected (checked) when menu opens. These are also returned when there is nobody to ask.
 *     Every line has to match one of the values exactly, otherwise error (exit code 1).
 *   - arrows up/down (or ctrl+p / ctrl+n) move the cursor, current option is shown in reverse colors
 *     no wrapping around: up on the first and down on the last option does nothing
 *   - arrow left jumps to the first option, arrow right to the last one (mac keyboards have no home / end keys).
 *     The same do: home / end, and where the terminal passes it: option (or shift) + arrow up / down.
 *     page up / page down move by height of the list.
 *   - tab toggles current option ([ ] not selected, [x] selected) and moves the cursor down.
 *     Unlike in checkbox.sh it is not space - space is needed for typing.
 *   - ctrl+t toggles all: selects not selected and unselects selected.
 *     Works on rows matching the search only (all rows when the search is empty), so:
 *     "type filter, ctrl+t, ctrl+u, type other filter, ctrl+t, enter" selects two groups.
 *   - ctrl+r resets: unselects all, also rows hidden by the search
 *   - enter confirms: prints all selected values (also these hidden by the search) and exits with code 0
 *   - esc cancels: nothing printed to stdout, exit code 1 (also ctrl+d). ctrl+c: exit code 130.
 *     So the caller can tell "unselected everything" (exit code 0, empty) from "cancelled".
 *   - stats (how many selected of how many) and controls are always visible under the list
 *   - values are rendered in bold as a column: padded to the longest value + 4 spaces, comments start after it
 *   - comment longer than available width is wrapped (on spaces) and continues under the comment column
 *   - when the list is higher than the terminal only part of it is shown and it scrolls with the cursor,
 *     "↑ more" / "↓ more" in the line above / under the list tells there is something hidden
 *   - adapts to the size of the terminal, also when it is resized while menu is open
 *   - menu is drawn on /dev/tty and keys are read from /dev/tty, because stdout is usually captured by $(...).
 *     It is wiped from the screen when done.
 *   - when there is nobody to ask nothing is shown and preselected values (or nothing) are returned immediately.
 *     That is when stdin is not a terminal (CI, cron, something piped in, or forced by caller with < /dev/null)
 *   - error messages go to stderr
 *   - --help or -h prints this comment to stdout (exit code 1)
 *   - called without --list prints this comment to stderr and exits with code 1
 *
 * Examples (can be called from any directory, just adjust path to the script):
 *
 * # simplest - list of values with printf, RESULT will be e.g. "apple\ncherry" (values separated with new line)
 * RESULT="$(NODE_OPTIONS= node bash/file/fuzzyMultiple.ts --list <(printf 'apple\nbanana\ncherry\n'))"
 *
 * # using the result - iterate over selected values
 * if [[ -n "${RESULT}" ]]; then
 *   while IFS= read -r VALUE; do
 *     echo "selected: >${VALUE}<"
 *   done <<< "${RESULT}"
 * fi
 *
 * # check exit code: non zero on esc or invalid list of options
 * if ! RESULT="$(NODE_OPTIONS= node bash/file/fuzzyMultiple.ts --list <(printf 'apple\nbanana\ncherry\n'))"; then
 *   echo "${0} error: cancelled"
 *   exit 1
 * fi
 *
 * # list of paths - PROMPT_DELIMITER="" because lines are just values (colon would be fine in them)
 * # type "fuzzy", ctrl+t to select all 3 matching, enter
 * FOUND="$(PROMPT_DELIMITER="" NODE_OPTIONS= node bash/file/fuzzyMultiple.ts --list <(cat <<EEE
 * bash/prompt/radio.sh
 * bash/prompt/checkbox.sh
 * bash/file/fuzzy.ts
 * bash/file/fuzzyMultiple.ts
 * bash/file/fuzzyCore.ts
 * README.md
 * EEE
 * ))"
 *
 * # values with comments, heredoc - RESULT will be e.g. "apple\ncherry"
 * # (type "red" to see searching in comments)
 * RESULT="$(NODE_OPTIONS= node bash/file/fuzzyMultiple.ts --list <(cat <<EEE
 * apple: red or green
 * banana: yellow
 * cherry: small and red
 * redcurrant: red, found in value and in comment
 * EEE
 * ))"
 *
 * # git branches with subject of last commit as a comment, custom delimiter
 * BRANCHES="$(PROMPT_DELIMITER=";" NODE_OPTIONS= node bash/file/fuzzyMultiple.ts --list <(git branch --format='%(refname:short);%(subject)'))"
 *
 * # --preselected - menu opens with "a" and "c" selected
 * RESULT="$(NODE_OPTIONS= node bash/file/fuzzyMultiple.ts --list <(printf 'a: first\nb: second\nc: third\n') --preselected <(printf 'a\nc\n'))"
 *
 * # --preselected with result of previous call - to let user correct previous selection
 * RESULT="$(NODE_OPTIONS= node bash/file/fuzzyMultiple.ts --list <(printf 'a: first\nb: second\nc: third\n') --preselected <(printf '%s' "${RESULT}"))"
 *
 * # --preselected and nobody to ask (stdin not a terminal) - no menu, RESULT will be "a\nc" immediately
 * RESULT="$(NODE_OPTIONS= node bash/file/fuzzyMultiple.ts --list <(printf 'a: first\nb: second\nc: third\n') --preselected <(printf 'a\nc\n') < /dev/null)"
 *
 * # nobody to ask and no --preselected - no menu, RESULT will be empty
 * RESULT="$(NODE_OPTIONS= node bash/file/fuzzyMultiple.ts --list <(printf 'a: first\nb: second\n') < /dev/null)"
 *
 * # long list (1000 options) - to see scrolling and searching: type "99", ctrl+t (selects all matching), ctrl+u
 * RESULT="$(NODE_OPTIONS= node bash/file/fuzzyMultiple.ts --list <(for I in {1..1000}; do echo "option${I}: description ${I}"; done))"
 *
 * # very long comments - to see wrapping, type e.g. "dolor" to see highlighting in wrapped text
 * RESULT="$(NODE_OPTIONS= node bash/file/fuzzyMultiple.ts --list <(cat <<EEE
 * yes: Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.
 * no: short comment
 * longer-value: Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.
 * EEE
 * ))"
 *
 * # --list with normal file
 * RESULT="$(NODE_OPTIONS= node bash/file/fuzzyMultiple.ts --list options.txt)"
 *
 * # error: "x" is not on the list, exit code 1
 * NODE_OPTIONS= node bash/file/fuzzyMultiple.ts --list <(printf 'a: first\nb: second\n') --preselected <(printf 'a\nx\n')
 *
 * # error: duplicated value "a", exit code 1
 * NODE_OPTIONS= node bash/file/fuzzyMultiple.ts --list <(printf 'a:one\nb:two\na:three\n')
 *
 * # error: list piped through stdin is not supported, exit code 1
 * printf 'a:one\nb:two\n' | NODE_OPTIONS= node bash/file/fuzzyMultiple.ts
 */

import { cli } from "./fuzzyCore.ts";

// for use from other modules: import { parseList, search } from "./fuzzyMultiple.ts"
export { cli, parseList, search } from "./fuzzyCore.ts";

if (import.meta.main) {
  await cli({ name: "bash/file/fuzzyMultiple.ts", url: import.meta.url, multiple: true });
}
