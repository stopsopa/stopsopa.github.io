# compose.tpl - Template rendering other templates, passing data down (strings, arrays, objects)

Files: `compose.tpl` (main), `partials/user_card.tpl` (included), `partials/macros.tpl` (imported library of macros).
Names in `include` / `import` are relative to the directory of the MAIN template (here `templates/`), `..` is not allowed.

What it shows:

1. `<% include "partials/user_card.tpl" %>` - the included file sees all variables of the place it is included from.
   To pass specific data wrap it in `<% with user = person, options = {"title": ..., "show_address": ...} %> ... <% endwith %>`:
   `user` (object from json) and `options` (object built in the template) exist only inside `with`.
2. `<% import "partials/macros.tpl" as m %>` + `<%= m.table(users, ["name", "age"], separator=" ; ") %>` - macro = function
   of another template: gets ONLY its arguments, any type: array of objects, array of strings, named args with defaults.
3. arguments built in the template (`users[0].roles`, string concatenation with `~`)
4. recursive macro over a nested object (`tree` of the json) - macro calls itself with `depth + 1`
5. template "in place": `<% macro badge(item) %>...<% endmacro %>` defined and called in the same file - no extra file needed
6. `<% set card %> ... <% endset %>` - output of an include captured into a variable, then filtered (`card | upper`)

Choose: `include` + `with` when the partial is a piece of a page using the same names; `import` + macro when it is a
reusable function with explicit arguments (recommended for anything bigger - no hidden dependencies on names).

Syntax (all templates): `<%= expr %>` value, `<% statement %>` (if / for / set / macro / include / import),
`<%# comment %>`. Engine: MiniJinja (Jinja2 language), details in `../../matcher/src/render.rs`.
Full list of builtin filters / tests: https://docs.rs/minijinja/latest/minijinja/filters/index.html,
https://docs.rs/minijinja/latest/minijinja/tests/index.html

## Call

From the root of the repository (relative path of the template is relative to pwd, absolute works from anywhere).
Json data on stdin, rendered text on stdout; error of the template (with its line) on stderr, exit code 1.

```bash
/bin/bash pages/ai/xx/agents_md/cli/matcher.sh --template pages/ai/xx/agents_md/cli/templates/compose.tpl <<'JSON'
{
  "users": [
    {
      "name": "anna",
      "age": 31,
      "active": true,
      "roles": [
        "admin",
        "dev"
      ],
      "address": {
        "city": "Warsaw",
        "street": "Prosta 1"
      }
    },
    {
      "name": "bob",
      "age": 45,
      "active": false,
      "roles": [
        "dev"
      ]
    },
    {
      "name": "carol",
      "age": 27,
      "active": true,
      "roles": [
        "ops",
        "dev"
      ],
      "address": {
        "city": "Krakow",
        "street": "Długa 7"
      }
    }
  ],
  "settings": {
    "timeout": 30,
    "retries": 3,
    "debug": false
  },
  "tree": {
    "name": "root",
    "children": [
      {
        "name": "a",
        "children": [
          {
            "name": "a1"
          },
          {
            "name": "a2"
          }
        ]
      },
      {
        "name": "b"
      }
    ]
  },
  "badges": [
    {
      "label": "build",
      "value": "ok"
    },
    {
      "label": "tests",
      "value": 128
    }
  ]
}
JSON

# or
cat data.json | /bin/bash pages/ai/xx/agents_md/cli/matcher.sh --template pages/ai/xx/agents_md/cli/templates/compose.tpl
echo '{"key":"value"}' | /bin/bash pages/ai/xx/agents_md/cli/matcher.sh --template pages/ai/xx/agents_md/cli/templates/compose.tpl
```

## Output

```text
1. include + with: partials/user_card.tpl for every user, "user" and "options" (object) passed explicitly
+-- ANNA (card 1)
|   age:   31
|   roles: admin, dev
|   city:  Warsaw, Prosta 1
+--
+-- BOB (card 2)
|   age:   45
|   roles: dev
+--
+-- CAROL (card 3)
|   age:   27
|   roles: ops, dev
|   city:  Krakow, Długa 7
+--

2. macro with an array of objects + an array of strings (+ named argument)
NAME ; AGE
anna ; 31
bob ; 45
carol ; 27

3. macro with an array built in this template
roles of anna:
  * admin
  * dev

4. recursive macro with a nested object from json
root
  a
    a1
    a2
  b

5. template defined in place (no file): a macro of this template, called with an object
[BUILD:ok] [TESTS:128] 
6. other template rendered to a variable (set block), then changed with a filter
+-- BOB (CAPTURED)
|   AGE:   45
|   ROLES: DEV
+--
```
