# bash/auth - specification

Living document: how the tool works and what was agreed. Update it with every change of behaviour.

## Purpose

Deliver secrets kept in a password manager (Bitwarden) to a shell script, using the browser extension
of the password manager as the transport. No cli of the password manager, no backend.

Contract with the user:

1. a script calls `auth.sh`
2. the browser opens on a fixed url of the landing page
3. Bitwarden matches a login item by that url and fills the generated form in
4. the user submits, the values come back to the script which called `auth.sh`

## Files

| file                                    | role                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------- |
| `bash/auth/auth.sh`                     | entry point, builds the url, adds sourced mode                         |
| `bash/auth/auth.ts`                     | listener on 127.0.0.1, opens the browser, output formats               |
| `auth.html` (root of the project)       | static landing page: form for the values / generator in direct mode    |
| `bash/auth/toBitwarden.ts`              | `project` + `script` -> query for the cli and regex for Bitwarden      |
| `bash/auth/toBitwarden.test.ts`         | tests: `node --test bash/auth/toBitwarden.test.ts`                     |
| `bash/auth/lib/`                        | state of the generator kept in the url (query params serialiser)       |
| `bash/auth/env_vars.sh`                 | baseline example: sourced `--map`                                      |
| `bash/auth/json.sh`                     | baseline example: sourced `--json`                                     |
| `scripts/secureenv.sh` (`xx secureenv`) | real usage: password for `securenv encrypt/decrypt`                    |

## Call

```
auth.sh "<suffix>" [--browser <name|path>] [--html] [--json <field> ... | --map <field> <ENV> ...]
```

- `<suffix>` - required, what goes after `/auth.html`, has to start with `?` or `#`.
  Convention: `?p=<project>&s=<script>` (see "Binding with Bitwarden").
- url of the page: `${PROD_SCHEMA}://${PROD_HOSTNAME}[:${PROD_PORT}]/auth.html<suffix>`.
  `PROD_*` come from `.env` of the project (through `bash/exportsource.sh`), variables already exported win.
  Port is skipped when empty or default for the schema.
- `--browser` or env var `BROWSER`: macOS application name or `*.app` path (`open -a`), linux/windows binary.
- `--html`: html from stdin is shown above the fields, its `<script>` tags are executed.
  It is a flag on purpose - stdin is never read without it.
- env vars: `AUTH_TIMEOUT` (sec, default 120), `AUTH_PORT` (default: free port picked by the system).
- only the values go to stdout, everything else to stderr. Exit code: 0 delivered, 1 error or timeout.

### Output modes

| arguments                   | executed (`/bin/bash auth.sh`)        | sourced (`source auth.sh`)                           |
| --------------------------- | ------------------------------------- | ---------------------------------------------------- |
| none                        | one field `password`, printed as is   | the same                                             |
| `--json <field> ...`        | one line: `{"field":"value",...}`     | assigned to `${JSON_STDOUT}` (not exported)          |
| `--map <field> <ENV> ...`   | lines `ENV='value'` (safe to source)  | exported to the calling shell, existing are replaced |

- sourced + error: message to stderr and `exit 1` of the calling script (`return 1` in interactive terminal).
- sourced `--map` internally: output of auth.ts -> mktemp file -> `bash/exportsource.sh <file> true` -> `eval`.
- default mode rejects empty password, other modes accept empty values.

### Fields

- names: `a-z A-Z 0-9 _`, unique, `state` is reserved. Env var names: `^[a-zA-Z_][a-zA-Z0-9_]*$`.
- each field is rendered as `<input id="<name>" name="<name>">`.
- `pass`, `secret` or `token` in the name: `type="password"`, `autocomplete="current-password"`.
- `user`, `login` or `email` in the name: `autocomplete="username"`.
- Bitwarden fills `username` / `password` from the login item itself and other fields from custom fields
  of the item with the same name. So at least one of `username`, `password` is needed.

## Flow

1. `auth.ts` starts http listener on `127.0.0.1` and generates one-time `state` (32 hex).
2. it opens `<url>#<port>.<state>.<field>,<field>,...[/<own hash>]`
   (`own hash` = hash given in `<suffix>`; the fragment is never sent to the server hosting the page).
3. `auth.html` builds one input per field and replaces the address with `<url><query>[#<own hash>]`.
4. optional html: `GET http://127.0.0.1:<port>/html?state=<state>`.
5. submit: `fetch()` `POST http://127.0.0.1:<port>/` with the fields and `state`.
   Blocked fetch: fallback to regular form POST, the listener responds with a redirect to `auth.html#delivered`.
6. `state` matches: values printed to stdout, 200, exit 0. Wrong `state`: 403.
7. the page removes the inputs and calls `onDelivered()` (top of `auth.html`) which closes the tab.

Listener: CORS only for the origin of the landing page, answers Private Network Access preflight,
body limit 64KB, lives as long as the process.

## Binding with Bitwarden

`toBitwarden(project, script)` returns:

```
project: https://github.com/stopsopa/stopsopa.github.io
script:  scripts/secureenv.sh

query:   ?p=github.com/stopsopa/stopsopa.github.io&s=scripts/secureenv.sh
regex:   .*[?&]p=github\.com/stopsopa/stopsopa\.github\.io&s=scripts/secureenv\.sh([&#].*)?$
```

- `project`: schema, trailing slashes and trailing `.git` are removed. `script`: only trimmed.
- nothing is url encoded: `?` `&` `#` and whitespaces in `project` / `script` are an error.
- `query` is the first argument of `auth.sh`.
- `regex` goes to the field "URI" of the login item, match detection "Regular expression".
- the regex ignores schema, host and port on purpose (decision: personal tool, the same record
  works on production and on local dev server).

## Direct mode of auth.html (generator)

When the page is opened without `#<port>.<state>.<fields>` it is not a call from `auth.sh`.
Instead of the form it shows the generator (status: **in progress**, agreed design below):

1. inputs: project url, script path -> shows `regex` (for Bitwarden) and `query` (for the cli), with copy buttons
2. two tabs (vanilla-tabs):
   - **env vars** (`--map`, as `env_vars.sh`): checkboxes `username` and `password` (at least one, both allowed),
     each with an input for the name of env var (default `USERNAME`, `PASSWORD`).
     Below: list of extra fields, each row two inputs: name of the field (= `id` and `name` of the input
     on the page) and name of env var.
   - **json** (`--json`, as `json.sh`): the same, but one input per extra field (list, not a map).
3. under the tabs: ace editor (`<ace-editor>`) with ready to paste snippet `source "${_DIR}/auth.sh" "<query>" --html ...`
   built from everything above.
4. the whole state of the generator is kept in the url (`bash/auth/lib`), so a link restores it.
5. styling: gcp-css.
