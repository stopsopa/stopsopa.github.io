# cliauth (bash/auth) - specification

Name of the tool: **cliauth**. Its env vars have the prefix `CLIAUTH_`
(`CLIAUTH_SCHEMA`, `CLIAUTH_HOSTNAME`, `CLIAUTH_PORT`, `CLIAUTH_NO_BROWSER`).
Before the rename the first three were `PROD_SCHEMA`, `PROD_HOSTNAME`, `PROD_PORT` - these still exist in `.env`
for the rest of the project and are still what `auth.html` validates (from `/public/preprocessed.js`),
`auth.sh` doesn't read them anymore. Not renamed: `AUTH_TIMEOUT`, `AUTH_PORT` (port of the listener,
`CLIAUTH_PORT` is the port of the landing page), `BROWSER`.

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

| file                                    | role                                                                |
| --------------------------------------- | ------------------------------------------------------------------- |
| `bash/auth/auth.sh`                     | entry point, builds the url, adds sourced mode                      |
| `bash/auth/auth.ts`                     | listener on 127.0.0.1, opens the browser, output formats            |
| `auth.html` (root of the project)       | static landing page: form for the values / generator in direct mode |
| `bash/auth/toBitwarden.ts`              | `project` + `script` -> query for the cli and regex for Bitwarden   |
| `bash/auth/toBitwarden.test.ts`         | tests: `node --test bash/auth/toBitwarden.test.ts`                  |
| `bash/auth/lib/`                        | state of the generator kept in the url (query params serialiser)    |
| `bash/auth/env_vars.sh`                 | baseline example: sourced `--map`                                   |
| `bash/auth/json.sh`                     | baseline example: sourced `--json`                                  |
| `scripts/secureenv.sh` (`xx secureenv`) | real usage: password for `securenv encrypt/decrypt`                 |

## Call

```
auth.sh "<suffix>" [--browser <name|path>] [--html] [--json <field> ... | --map <field> <ENV> ...]
```

- `<suffix>` - required, what goes after `/auth.html`, has to start with `?` or `#`.
  Convention: `?p=<project>&s=<script>` (see "Binding with Bitwarden").
- url of the page: `${CLIAUTH_SCHEMA}://${CLIAUTH_HOSTNAME}[:${CLIAUTH_PORT}]/auth.html<suffix>`.
  `CLIAUTH_*` are optional: exported in the environment > `.env` of the project (optional file, through
  `bash/exportsource.sh`) > defaults hardcoded in `auth.sh` (`https`, `stopsopa.github.io`, empty port =
  https://stopsopa.github.io/auth.html).
- `auth.sh --generate <script> [extra query]` only prints the url of the generator:
  `<prefix>/auth.html?project=<git remote origin as https url>&script=<script>[&<extra query>]`.
  Port is skipped when empty or default for the schema.
- `--browser` or env var `BROWSER`: macOS application name or `*.app` path (`open -a`), linux/windows binary.
- `--html`: html from stdin is shown above the fields, its `<script>` tags are executed.
  It is a flag on purpose - stdin is never read without it.
- env vars: `AUTH_TIMEOUT` (sec, default 120), `AUTH_PORT` (default: free port picked by the system).
- only the values go to stdout, everything else to stderr. Exit code: 0 delivered, 1 error or timeout.

### Output modes

| arguments                 | executed (`/bin/bash auth.sh`)       | sourced (`source auth.sh`)                           |
| ------------------------- | ------------------------------------ | ---------------------------------------------------- |
| none                      | one field `password`, printed as is  | the same                                             |
| `--json <field> ...`      | one line: `{"field":"value",...}`    | assigned to `${JSON_STDOUT}` (not exported)          |
| `--map <field> <ENV> ...` | lines `ENV='value'` (safe to source) | exported to the calling shell, existing are replaced |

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

### Terminal mode: `CLIAUTH_NO_BROWSER=true`

For pure terminal environment (ssh, server without a browser). Only the exact value `true` switches it on.

1. no listener is launched, no browser is opened
2. printed to stderr (stdout is reserved for the values, it is usually captured by `$(...)`):
   - the url which would be opened in the browser
   - the name of the login item in Bitwarden = query string of that url (`?p=...&s=...`),
     to find the values in the password manager manually
3. the fields are asked one by one, in the order given to `--json` / `--map` (default mode: `password`).
   Input is read from `/dev/tty`, not from stdin - so it works inside `$(...)`, in sourced mode and with `--html`
   heredoc. Field with `pass`, `secret` or `token` in the name is not echoed.
   Default mode asks again when the password is empty, other modes accept empty values (as in the browser).
4. after the last field: the same output as usual (plain / json / `ENV='value'` lines), exit 0 -
   `auth.sh` continues exactly as after the delivery from the browser (also exports in sourced mode).

Ignored in this mode: `--html` (stdin is not read), `--browser`, `AUTH_TIMEOUT` (no timeout), `AUTH_PORT`.
Ctrl+C or closing the terminal: `auth.ts error: ...` on stderr, exit 1.
`CLIAUTH_SCHEMA`, `CLIAUTH_HOSTNAME`, `CLIAUTH_PORT` are still used (or their defaults): the url is built and printed.

```
CLIAUTH_NO_BROWSER=true /bin/bash bash/auth/env_vars.sh

auth.ts: CLIAUTH_NO_BROWSER=true - terminal mode: no listener, no browser

  url (would be opened in the browser):  https://stopsopa.github.io/auth.html?p=github.com/stopsopa/stopsopa.github.io&s=scripts/secureenv.sh
  name of the login item in Bitwarden:   ?p=github.com/stopsopa/stopsopa.github.io&s=scripts/secureenv.sh

  provide the values (Ctrl+C to cancel):

  username: admin
  password (not echoed):
```

### Ending without the values

The terminal and the tab watch each other through one connection: the page opens
`GET http://127.0.0.1:<port>/wait?state=<state>`, the listener answers straight away and never finishes
the response. The connection lives as long as both sides live, so its end tells each side that the other is gone.

| what happened                                | who notices | result                                                                   |
| -------------------------------------------- | ----------- | ------------------------------------------------------------------------ |
| Ctrl+C in the terminal, timeout, kill        | the page    | inputs removed, message shown, `onCancelled()` -> the tab is closed      |
| the tab closed (or reloaded, browser closed) | `auth.ts`   | `auth.ts error: the tab of the browser was closed ...` on stderr, exit 1 |

- `onCancelled()` is defined at the top of `auth.html`, by default it does the same as `onDelivered()`: closes the tab.
  Browser might refuse to close the tab (e.g. Firefox) - then it stays with the message.
- exit 1 of `auth.ts` behaves as every other error of `auth.sh`: in sourced mode the calling script is terminated.
- not treated as cancellation: end of the listener / closing the tab after correct values were sent.
- when the browser blocks fetch to 127.0.0.1 the connection is never established: nothing is watched,
  both sides behave as before (the tab stays open, the terminal waits for the timeout).
- reload of the page is the same as closing it: after loading the address has no `#<port>.<state>.<fields>` anymore.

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
- `query` is the first argument of `auth.sh`. Convention: use it also as the name of the login item in Bitwarden
  (the generator labels that field "Name of the login item in Bitwarden").
- `regex` goes to the field "URI" of the login item, match detection "Regular expression".
- the regex ignores schema, host and port on purpose (decision: personal tool, the same record
  works on production and on local dev server).

## Direct mode of auth.html (generator)

When the page is opened without `#<port>.<state>.<fields>` it is not a call from `auth.sh`.
Instead of the form it shows the generator:

0. at the very top: current url of the page in one not wrapped line (`<pre>`, scrolled horizontally)
   with copy button, refreshed after every change - the url carries the whole state of the generator.

1. inputs: project url, script path -> shows `regex` (for Bitwarden) and `query` (for the cli), with copy buttons.
   Next to the regex: list of custom fields to create in the login item (the extra fields).
2. two tabs (vanilla-tabs, the copy from `/noprettier`, manual `bind()` + `active({ onChange })`):
   - **env vars** (`--map`, as `env_vars.sh`): checkboxes `username` and `password` (at least one, both allowed),
     each with an input for the name of env var (default `USERNAME`, `PASSWORD`).
     Below: list of extra fields, each row two inputs: name of the field (= `id` and `name` of the input
     on the page) and name of env var (empty = name of the field in upper case).
   - **json** (`--json`, as `json.sh`): the same, but one input per extra field (list, not a map).
   - both tabs edit the same state: fields defined in one tab are present in the other.
   - name of an extra field is corrected while typing: whitespaces -> `_`, then everything what is not
     `a-z A-Z 0-9 _` is removed. Env var is derived from it immediately (name in upper case),
     unless the user typed own env var (different than derived from the previous name) - then it is left alone.
3. under the tabs: `<ace-editor>` (read only) with ready to paste snippet
   `source "${_DIR}/auth.sh" "<query>" --html --map ... <<EEE` or `... --json ... <<EEE`, with copy button.
   `"${@}"` is not passed to auth.sh in the snippet: arguments of the calling script are not arguments of auth.sh.
   The snippet starts with a comment with the current url of the generator (the same as at the top of the page),
   to come back and change it later. It ends with `cat <<EEE` block printing the delivered values.
4. validation (the same rules as `auth.ts`): names of fields, names of env vars (tab env vars only), uniqueness,
   at least one of `username` / `password`. Problems are listed above the snippet, the snippet is still generated.
5. styling: gcp-css (embedded in `auth.html`).

### Link from the form to the generator

The page opened by `auth.sh` shows small link "generator" centered at the bottom of the page (new tab).
It opens the generator prepopulated with what the form knows: `p` -> `project`, `s` -> `script`,
fields from the hash -> `username` / `password` checkboxes and extra fields.
Names of env vars and the mode are not known to the page: defaults are shown (env var = name in upper case, tab env vars).

### State in the url

`bash/auth/lib/queryParams.ts` - vanilla version of
https://github.com/stopsopa/select-component/tree/main/vite-project/src/pages/params with the same shape of the config
(`default`, `encode`, `decode`). Parameter equal to its default is not in the url, unknown parameters survive,
the url is changed with `history.replaceState`.

| parameter     | default    | meaning                           |
| ------------- | ---------- | --------------------------------- |
| `project`     | `""`       | url of the project, as typed      |
| `script`      | `""`       | path of the script, as typed      |
| `mode`        | `map`      | active tab: `map` or `json`       |
| `username`    | `true`     | checkbox                          |
| `password`    | `true`     | checkbox                          |
| `usernameEnv` | `USERNAME` | env var for username              |
| `passwordEnv` | `PASSWORD` | env var for password              |
| `fields`      | `[]`       | extra fields: `name:ENV,name:ENV` |

The mapping (what is stored where, `encode` / `decode` of each parameter) is defined in `auth.html`:
`createQueryParams({...})` in the module script at the end of `<body>`.

Fix applied to the library (described at the top of `queryParams.ts`): `:` `,` `/` are not percent encoded
in the url, to keep it readable - `?fields=abc:ABC,def:DEF&project=https://github.com/a/b`.
It can't be done in the mapping: `encode` only returns a string which the library encodes later.

### Modules loaded by the generator

| file                           | role                                            | tests                               |
| ------------------------------ | ----------------------------------------------- | ----------------------------------- |
| `bash/auth/toBitwarden.ts`     | project + script -> `{ query, regex }`          | `bash/auth/toBitwarden.test.ts`     |
| `bash/auth/lib/queryParams.ts` | state <-> query string                          | `bash/auth/lib/queryParams.test.ts` |
| `bash/auth/lib/snippet.ts`     | state -> snippet, `collect()` = fields + errors | `bash/auth/lib/snippet.test.ts`     |

The page loads their `*.js` transpiled next to them (`transpile.sh transpile.ignore`, see TRANSPILATION.md).
`*.test.ts` are excluded in `transpile.ignore`.
