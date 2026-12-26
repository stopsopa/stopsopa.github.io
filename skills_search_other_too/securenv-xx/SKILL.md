---
name: securenv-xx
description: Mount secureenv in xx.ts
license: GPL-2.0-only
metadata:
  author: stopsopa
  version: "1.0.0"
  website: https://github.com/stopsopa/stopsopa.github.io
  created: "2026-12-26 05:42:10"
---

# securenv-xx

Adds `xx secureenv` command to the project: interactive menu to encode `.env` -> `.env.enc` or decode
`.env.enc` -> `.env` with the `securenv` cli (https://github.com/stopsopa/securenv). Password for `securenv`
is not typed in the terminal - it is delivered from Bitwarden through the browser page `auth.html`
(`bash/auth/auth.sh`).

All paths below are relative to the root of the target project (directory with `xx.ts`). Files have to land in
exactly these locations, because they refer to each other by these paths.

## What is needed

| file                      | role                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------ |
| `scripts/secureenv.sh`    | the command itself: checks `securenv` cli, gets the password, runs encrypt / decrypt |
| `bash/file/fuzzy.ts`      | interactive menu used by the `xx.ts` entry                                           |
| `bash/file/fuzzyCore.ts`  | imported by `fuzzy.ts` (`./fuzzyCore.ts`)                                            |
| `bash/auth/auth.sh`       | sourced by `scripts/secureenv.sh`, opens `auth.html` and exports `PASSWORD`          |
| `bash/auth/auth.ts`       | executed by `auth.sh` (listener on 127.0.0.1 receiving the values from the browser)  |
| `bash/exportsource.sh`    | required by `auth.sh` (reads `.env`, exports received values)                        |

Other requirements:

- `node` with native type stripping (runs `*.ts` directly)
- `securenv` cli in PATH - `scripts/secureenv.sh` detects that it is missing and prints how to install it
- `.env` in the project root with `ENCODEMASK` (generated in step 5). `CLIAUTH_SCHEMA`, `CLIAUTH_HOSTNAME`, `CLIAUTH_PORT`
  are not needed - `auth.sh` defaults to https://stopsopa.github.io/auth.html

## How to talk to the user (IMPORTANT)

Be short and precise. Don't narrate what was downloaded, don't review the downloaded scripts, don't list
observations about the project, don't ask side questions. The whole run has only two messages:

1. the pause in step 3 - exactly this shape, nothing more:

   ```
   Open this link, decide there what you need and give me back the string it generates:

   <link>

   expected form: ?p=github.com/<owner>/<repo>&s=scripts/secureenv.sh
   ```

2. the final report from step 6 (few lines)

Anything really blocking (a step failed and can't be worked around) - one line, in the message where it matters.

## Steps

### 1. Download the files

Run from the root of the target project (`mkdir -p` makes sure target directories exist):

```sh
mkdir -p scripts bash/file bash/auth

curl -fL -o scripts/secureenv.sh   https://stopsopa.github.io/scripts/secureenv.sh
curl -fL -o bash/file/fuzzy.ts     https://stopsopa.github.io/bash/file/fuzzy.ts
curl -fL -o bash/file/fuzzyCore.ts https://stopsopa.github.io/bash/file/fuzzyCore.ts
curl -fL -o bash/auth/auth.sh      https://stopsopa.github.io/bash/auth/auth.sh
curl -fL -o bash/auth/auth.ts      https://stopsopa.github.io/bash/auth/auth.ts
curl -fL -o bash/exportsource.sh   https://stopsopa.github.io/bash/exportsource.sh
```

Files which already exist in the target project are overwritten with the downloaded version without asking
(the user reviews it with `git diff`) - just list overwritten files in one line of the final report.

### 2. Add the entry to `xx.ts`

(When the project has `xx.cjs` instead of `xx.ts` - add it there, the same way.)

Add to the list of commands in `xx.ts` of the target project (it is inside a template literal, so `${...}` of
the shell has to stay escaped as `\${...}`).

Position: second command from the top - right under `help` (`xx help`), above all other commands.
When `xx.ts` has no `help` entry in the list put it as the first one:

```ts
    [`secureenv`]: {
      command: `
cat <<EEE

encode:    .env     -> .env.enc

decode:    .env.enc -> .env

EEE

# interactive menu (bash/file/fuzzy.ts) - selected line is the command to execute
# PROMPT_DELIMITER="": whole line is the value (no "value:comment" splitting)
SELECTED="$(PROMPT_DELIMITER="" NODE_OPTIONS= node bash/file/fuzzy.ts --list <(cat <<EEE
/bin/bash scripts/secureenv.sh encode
/bin/bash scripts/secureenv.sh decode
EEE
))"

if [[ -z "\${SELECTED}" ]]; then
  echo "xx secureenv error: nothing selected"
  exit 1
fi

cat <<EEE

\${SELECTED}

EEE

eval "\${SELECTED}"
`,
      description: `encode .env -> .env.enc or decode .env.enc -> .env (choose from the menu)`,
      confirm: false,
      source: false,
    },
```

### 3. Generate the link for the user (Bitwarden secret of this project)

Downloaded `scripts/secureenv.sh` has the link and the phrase of the stopsopa.github.io project hardcoded:

```sh
# generated with (open to change it):
# https://stopsopa.github.io/auth.html?project=https://github.com/stopsopa/stopsopa.github.io&script=scripts/secureenv.sh
source "bash/auth/auth.sh" "?p=github.com/stopsopa/stopsopa.github.io&s=scripts/secureenv.sh" --html --map password PASSWORD <<EEE
```

Every project needs its own (the phrase is what Bitwarden matches the secret by).

1. Generate the link in the target project (run from its root):

   ```sh
   /bin/bash bash/auth/auth.sh --generate scripts/secureenv.sh
   ```

   It prints the link with `project` (from `git remote get-url origin`) and `script` injected, e.g.:

   ```
   https://stopsopa.github.io/auth.html?project=https://github.com/stopsopa/job-offers&script=scripts/secureenv.sh
   ```

   Fallback when `--generate` fails: build the same link by hand (`project` = origin remote normalised to
   `https://github.com/<owner>/<repo>`, no `.git`). No remote: ask the user for the url of the project.

2. Send the user the message from "How to talk to the user" with that link. Don't explain Bitwarden, fields or
   anything else - the page explains itself.

Stop here and wait for the string (`?p=github.com/<owner>/<repo>&s=scripts/secureenv.sh`). Don't invent it.

### 4. Update local `scripts/secureenv.sh`

Update both lines in `scripts/secureenv.sh` of the target project:

1. the link in the comment above `source` - replace with the link generated in step 3
   (create that two line comment when the downloaded version doesn't have it)
2. the first argument of `source "bash/auth/auth.sh"` - replace with the string returned by the user

```sh
# generated with (open to change it):
# <link from step 3>
source "bash/auth/auth.sh" "<string from the user>" --html --map password PASSWORD <<EEE
```

Nothing else in that file changes. (Exception: when the downloaded line is `source"bash/auth/auth.sh"` - no space
after `source`, a bug of one published version - add the space silently, the script doesn't work without it.)

### 5. `ENCODEMASK` in `.env`

`ENCODEMASK` - regex selecting names of variables which `securenv` should encrypt (the script passes
`--mask ENCODEMASK`). When `.env` already has `ENCODEMASK` leave it as is. Otherwise generate it:

1. List only the NAMES of variables from `.env` - never read or print the values (they are secrets):

   ```sh
   grep -oE '^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*=' .env | sed -E 's/^[[:space:]]*(export[[:space:]]+)?//; s/=$//'
   ```

2. Pick the names which look like secrets:
   - by words in the name: `PASSWORD`, `PASS`, `PWD`, `SECRET`, `TOKEN`, `KEY` (`API_KEY`, `PRIVATE_KEY`, `ACCESS_KEY`),
     `CREDENTIAL`, `AUTH`, `CERT`, `SALT`, `SIGNATURE`, `DSN`, `CONNECTION_STRING`, `WEBHOOK`
   - by service: `DATABASE_URL` and other urls which usually embed credentials, `CLIENT_SECRET`,
     identifiers of private accounts (`*_EMAIL`, `*_CLIENT_ID`) when in doubt
   - never: `ENCODEMASK` itself (it is read as plain value from `.env.enc`), `CLIAUTH_*`, and obviously public
     configuration (`PORT`, `HOST`, `NODE_ENV`, `PROJECT_NAME`, feature flags, public urls)
   - not sure about a name: include it - an encrypted public value does no harm, a leaked secret does

3. Add the line to `.env` (at the top). Exact names in one anchored group, a prefix only when a whole family
   of variables is secret:

   ```sh
   ENCODEMASK="/(^FIREBASE_|^(API_KEY|DB_PASSWORD|GITHUB_TOKEN)$)/"
   ```

No `.env` in the project, or no name looks like a secret: don't create anything, put the line with the example
above in the final report for the user to fill in.

### 6. Report

Final message, only these lines:

- usage: `xx secureenv` (from the project root)
- `ENCODEMASK` added to `.env`: list of the names it covers, in one line, to review
  (or: "set `ENCODEMASK` in `.env`" with the example - when it was not generated)
- overwritten files (only when there were any)
- `.env.enc` is the file to commit, `.env` should be in `.gitignore` - only when `.env` is not ignored
