# loops.tpl - Loops over arrays and objects

What it shows:

- `for x in list` with loop variables: `loop.index` (from 1), `loop.index0`, `loop.length`, `loop.first`, `loop.last`,
  `loop.cycle("odd", "even")`
- `for x in list if cond` - filter inside the loop, `loop.*` counts only the matching items
- `for ... else` - the `else` part when the list is empty
- object: `for key, value in obj | items` (order of the json) or `obj | dictsort` (sorted by key)
- nested loops
- filters on lists of objects: `map(attribute=...)`, `selectattr("active")`, `rejectattr`, `sort(attribute=..., reverse=true)`,
  `sum(attribute=...)`, `unique`, `first`, `last`, `groupby("field")` (-> `group.grouper`, `group.list`)
- `sum(start=[])` on a list of lists = flatten

NOTICE: there is no `break` / `continue` - use `for ... if cond` or filters (`selectattr`, slicing `list[:3]`).

Syntax (all templates): `<%= expr %>` value, `<% statement %>` (if / for / set / macro / include / import),
`<%# comment %>`. Engine: MiniJinja (Jinja2 language), details in `../../matcher/src/render.rs`.
Full list of builtin filters / tests: https://docs.rs/minijinja/latest/minijinja/filters/index.html,
https://docs.rs/minijinja/latest/minijinja/tests/index.html

## Call

From the root of the repository (relative path of the template is relative to pwd, absolute works from anywhere).
Json data on stdin, rendered text on stdout; error of the template (with its line) on stderr, exit code 1.

```bash
/bin/bash pages/ai/xx/agents_md/cli/matcher.sh --template pages/ai/xx/agents_md/cli/templates/loops.tpl <<'JSON'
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
cat data.json | /bin/bash pages/ai/xx/agents_md/cli/matcher.sh --template pages/ai/xx/agents_md/cli/templates/loops.tpl
echo '{"key":"value"}' | /bin/bash pages/ai/xx/agents_md/cli/matcher.sh --template pages/ai/xx/agents_md/cli/templates/loops.tpl
```

## Output

```text
1/3 anna (first), row: odd
2/3 bob, row: even
3/3 carol (last), row: odd

only active (for ... if):
  - anna
  - carol

for ... else (empty list):
  list was empty

object (key, value) sorted by key:
  debug = False
  retries = 3
  timeout = 30

object in the order of the json:
  timeout = 30
  retries = 3
  debug = False

nested (user -> roles):
  anna: admin, dev
  bob: dev
  carol: ops, dev

filters on lists:
  names:          anna, bob, carol
  active names:   anna, carol
  inactive count: 1
  sorted by age:  bob, anna, carol
  sum of ages:    103
  unique roles:   admin, dev, ops
  first / last:   anna / carol

groupby active:
  False: bob
  True: anna, carol
```
