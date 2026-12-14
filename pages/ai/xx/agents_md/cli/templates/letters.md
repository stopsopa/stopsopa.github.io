# letters.tpl - Uppercase + iterate over a string 2 letters at a time

What it shows:

- `.toUpperCase()`: filter `upper` - `<%= word | upper %>`; only the first letter: slicing `word[:1] | upper` + `word[1:]`
  (or builtin `capitalize`, which also lowers the rest)
- 2 letters at a time, three ways:
  1. `word | chunks(2)` - filter added by matcher (src/render.rs), string -> list `["ab","cd","ef","g"]`,
     any size: `chunks(3)`
  2. pure Jinja: `range(0, word | length, 2)` (start, stop, step) + slicing `word[i:i + 2]`
  3. pure Jinja: `word | list` (list of characters) `| batch(2)` (lists of 2) `| join` per batch
- `loop.index` (from 1), `loop.last` - variables inside every `for`
- `chunks(2) | join(" ")` - filter output goes to the next filter

Syntax (all templates): `<%= expr %>` value, `<% statement %>` (if / for / set / macro / include / import),
`<%# comment %>`. Engine: MiniJinja (Jinja2 language), details in `../../matcher/src/render.rs`.
Full list of builtin filters / tests: https://docs.rs/minijinja/latest/minijinja/filters/index.html,
https://docs.rs/minijinja/latest/minijinja/tests/index.html

## Call

From the root of the repository (relative path of the template is relative to pwd, absolute works from anywhere).
Json data on stdin, rendered text on stdout; error of the template (with its line) on stderr, exit code 1.

```bash
/bin/bash pages/ai/xx/agents_md/cli/matcher.sh --template pages/ai/xx/agents_md/cli/templates/letters.tpl <<'JSON'
{
  "word": "abcdefg"
}
JSON

# or
cat data.json | /bin/bash pages/ai/xx/agents_md/cli/matcher.sh --template pages/ai/xx/agents_md/cli/templates/letters.tpl
echo '{"key":"value"}' | /bin/bash pages/ai/xx/agents_md/cli/matcher.sh --template pages/ai/xx/agents_md/cli/templates/letters.tpl
```

## Output

```text
upper:       ABCDEFG
upper first: Abcdefg
chunks:
  1. ab -> AB
  2. cd -> CD
  3. ef -> EF
  4. g -> G
slicing:
  [0:2] ab
  [2:4] cd
  [4:6] ef
  [6:8] g
batch:       AB-CD-EF-G
joined:      ab cd ef g
```
