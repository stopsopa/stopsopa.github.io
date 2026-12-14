# basics.tpl - Variables, filters, conditions

What it shows:

- value of a variable, nested field (`user.address.city`), index of an array (`tags[0]`, `tags[-1]` = last)
- string filters: `upper` (= `.toUpperCase()`), `lower`, `title`, `capitalize`, `replace`, `trim`, `length`,
  `reverse`, chained left to right: `padded | trim | upper`
- `default("...")` for an optional field - a missing variable without it is an error (strict mode), not an empty string
- math: `+ - * /`, `//` integer division, `%` modulo, `round(2)`; `~` joins anything to a string
- `<% set x = ... %>` own variable
- `if / elif / else / endif`, inline `"a" if cond else "b"`, tests `is defined`, `is string`, `is number`, `in`
- whitespace control: `-` inside the tag trims whitespace on that side: `<%=- name -%>`

NOTICE: booleans print as `True` / `False` (Python style of Jinja). For a shell / json use `<%= flag | lower %>`
or `<%= flag | json %>` -> `true`.

Syntax (all templates): `<%= expr %>` value, `<% statement %>` (if / for / set / macro / include / import),
`<%# comment %>`. Engine: MiniJinja (Jinja2 language), details in `../../matcher/src/render.rs`.
Full list of builtin filters / tests: https://docs.rs/minijinja/latest/minijinja/filters/index.html,
https://docs.rs/minijinja/latest/minijinja/tests/index.html

## Call

From the root of the repository (relative path of the template is relative to pwd, absolute works from anywhere).
Json data on stdin, rendered text on stdout; error of the template (with its line) on stderr, exit code 1.

```bash
/bin/bash pages/ai/xx/agents_md/cli/matcher.sh --template pages/ai/xx/agents_md/cli/templates/basics.tpl <<'JSON'
{
  "name": "john doe",
  "padded": "  spaced  ",
  "count": 7,
  "tags": [
    "css",
    "node",
    "bash"
  ],
  "user": {
    "admin": true,
    "address": {
      "city": "Warsaw"
    }
  }
}
JSON

# or
cat data.json | /bin/bash pages/ai/xx/agents_md/cli/matcher.sh --template pages/ai/xx/agents_md/cli/templates/basics.tpl
echo '{"key":"value"}' | /bin/bash pages/ai/xx/agents_md/cli/matcher.sh --template pages/ai/xx/agents_md/cli/templates/basics.tpl
```

## Output

```text
name:            john doe
upper:           JOHN DOE
lower:           john doe
title:           John Doe
capitalize:      John doe
replace:         j0hn d0e
length:          8
reversed:        eod nhoj
trim + upper:    [SPACED]
nested field:    Warsaw
index of array:  css / last: bash
default:         no nickname
math:            15 / 1.75 / 1 / 3
concat (~):      john doe-7
set:             Hello, John Doe!
if:              count is medium (7)
inline if:       admin
test:            nickname is not defined
in:              "css" is in tags
types:           name is a string, count is a number
whitespace:      [john doe]
```
