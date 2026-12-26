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
- `.env` in the project root with `ENCODEMASK` (step 5). `CLIAUTH_SCHEMA`, `CLIAUTH_HOSTNAME`, `CLIAUTH_PORT`
  are not needed - `auth.sh` defaults to https://stopsopa.github.io/auth.html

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

If any of these files already exists in the target project compare before overwriting and ask the user when
they differ.

### 2. Add the entry to `xx.ts`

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

Downloaded `scripts/secureenv.sh` has the phrase of the stopsopa.github.io project hardcoded:

```sh
source "bash/auth/auth.sh" "?p=github.com/stopsopa/stopsopa.github.io&s=scripts/secureenv.sh" --html --map password PASSWORD <<EEE
```

Every project needs its own phrase (it is what Bitwarden matches the secret by). To get it:

1. Generate the link in the target project (run from its root):

   ```sh
   /bin/bash bash/auth/auth.sh --generate scripts/secureenv.sh
   ```

   It prints the url of the generator with `project` (from `git remote get-url origin` of the target project)
   and `script` already injected, e.g. for this repository:

   ```
   https://stopsopa.github.io/auth.html?project=https://github.com/stopsopa/stopsopa.github.io&script=scripts/secureenv.sh
   ```

   When it fails (no git repository, no remote `origin`) ask the user for the url of the project.

2. Present that url to the user as a clickable link and ask them to:
   - open it and create the secret in Bitwarden for it (the password `securenv` will encrypt / decrypt with,
     field `password` - the script reads it with `--map password PASSWORD`)
   - return the string the page gives, in the form:

     ```
     ?p=github.com/<owner>/<repo>&s=scripts/secureenv.sh
     ```

Stop here and wait for that string. Don't invent it.

### 4. Update local `scripts/secureenv.sh`

Replace the first argument of `source "bash/auth/auth.sh"` in `scripts/secureenv.sh` of the target project with
the string returned by the user:

```sh
source "bash/auth/auth.sh" "<string from the user>" --html --map password PASSWORD <<EEE
```

Nothing else in that file changes. (Exception: when the downloaded line is `source"bash/auth/auth.sh"` - no space
after `source`, a bug of one published version - add the space, the script doesn't work without it.)

### 5. `.env`

Tell the user to set `ENCODEMASK` in `.env` in the project root - regex selecting names of variables which `securenv`
should encrypt (the script passes `--mask ENCODEMASK`), e.g.:

```sh
ENCODEMASK="/(^FIREBASE_|^(API_KEY|DB_PASSWORD)$)/"
```

`ENCODEMASK` itself has to stay not encrypted - it is read from `.env.enc` / `.env` as plain value.

### 6. Report

Tell the user:

- usage: `xx secureenv` (or directly `/bin/bash scripts/secureenv.sh encode|decode`), always from the project root
- `.env.enc` is the file to commit, `.env` should be in `.gitignore`
- `ENCODEMASK` has to be set in `.env` (step 5)
