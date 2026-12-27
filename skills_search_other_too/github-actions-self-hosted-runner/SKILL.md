---
name: github-actions-self-hosted-runner
description: Prepares a repository to run its GitHub Actions jobs on the user's own mac (self-hosted runner, e.g. when GitHub's macos runners are not available) - brings scripts/ghrunner.sh (start / stop / status of the runner, with a menu), registers it as command "ghrunner" in xx.ts and points the workflow to the runner. Use when the user mentions a self-hosted runner, ghrunner, "lend my machine to GitHub Actions" or jobs waiting for a macos runner.
license: GPL-2.0-only
metadata:
  author: stopsopa
  version: "1.0.0"
  website: https://github.com/stopsopa/stopsopa.github.io
  created: "2026-12-27 19:22:42"
---

# What this is

A job of GitHub Actions can run on the user's own mac instead of a runner of GitHub. The mac runs a small
program of GitHub (the "runner"), registered for one repository; it waits for jobs of that repository and
executes them.

The runner belongs to a separate macOS user (`ghrunner`), so a job can't reach the files and the ssh-agent
of the user who works on that mac. The working user starts and stops it with one script:

```sh
/bin/bash scripts/ghrunner.sh            # menu: status / start / stop, in a loop until esc
/bin/bash scripts/ghrunner.sh status     # is it running here + what GitHub says + link to the runners page
/bin/bash scripts/ghrunner.sh start      # in the background (sudo asks for the password of the working user)
/bin/bash scripts/ghrunner.sh stop
GHRUNNER_IDLE_MINUTES=120 /bin/bash scripts/ghrunner.sh start   # stops itself after 2 h without a job (default: 30 min, 0: never)
```

The runner **stops itself** when it had no job for `GHRUNNER_IDLE_MINUTES`: nobody has to remember to
turn it off, a forgotten runner doesn't listen for days. A job which is running is never interrupted.

This skill prepares a repository for it. Four parts, do them in this order.

# 1. The runner itself (the user does it, once)

Creating the macOS user and registering the runner needs the browser, a password and a one-time token of
GitHub: it can't be done by you. Send the user to the guide and wait until they say it is done:

https://github.com/stopsopa/gitz/blob/main/runner.md

What the guide leads to (to check with the user, not to repeat to them):

- a macOS user `ghrunner` (type Standard, not Administrator)
- in a terminal of the working user: `su - ghrunner`, and there the "Download" and "Configure" lines from
  `https://github.com/<owner>/<repository>/settings/actions/runners/new` (macOS, ARM64)
- the runner ends in `/Users/ghrunner/actions-runner` (the defaults of the script below)

Is it registered (read only, you can run it): `gh api repos/<owner>/<repository>/actions/runners`.
A runner is registered for ONE repository (a personal account of GitHub has no runners shared between
repositories, only an organization has). Another repository: another directory, e.g.
`/Users/ghrunner/actions-runner-<repository>`, and `GHRUNNER_DIR` for the script (see part 3).

# 2. The scripts

Two files, downloaded into the project under the same paths they have on the server. Run from the root of
the project. A file which already exists is not overwritten without asking the user.

```sh
if [ -f scripts/ghrunner.sh ]; then
  echo "scripts/ghrunner.sh already exists"
else
  curl -fsSL --create-dirs -o scripts/ghrunner.sh https://stopsopa.github.io/scripts/ghrunner.sh
fi

if [ -f bash/prompt/radio.sh ]; then
  echo "bash/prompt/radio.sh already exists"
else
  curl -fsSL --create-dirs -o bash/prompt/radio.sh https://stopsopa.github.io/bash/prompt/radio.sh
fi
```

- `scripts/ghrunner.sh`: start / stop / status. Its top comment is its documentation, read it.
- `bash/prompt/radio.sh`: the menu `ghrunner.sh` shows when it is called without an argument. It looks for
  it exactly there: `<root of the project>/bash/prompt/radio.sh`. Without the file only the menu doesn't
  work, `start`, `stop` and `status` given as argument do.
- The paths are fixed: `scripts/ghrunner.sh` and `bash/prompt/radio.sh`, relative to the root of the project.
- Don't modify the downloaded files. To update one, download it again (the same `curl` without the `if`).
- If `curl` fails, stop and report it. Don't write the files by hand.
- No executable permissions, no shebang: they are called with `/bin/bash <file>`.
- Commit both files.

Needed on the mac: `gh` (logged in) for `status`, and the working user has to be allowed to `sudo`.

# 3. The command in xx.ts

Follow the `xx` skill for everything about the format. Add one command to the list (flat, a literal entry,
before `...setup`):

```ts
    [`ghrunner`]: {
      command: `
set -e

/bin/bash scripts/ghrunner.sh "\${@}"
`,
      description: `self-hosted GitHub Actions runner of this mac, run as user ghrunner through sudo. Argument: start | stop | status, no argument: a menu to choose one  [scripts/ghrunner.sh]`,
    },
```

And in the text of the `help` command of that `xx.ts`:

```
  xx ghrunner start        start the self-hosted GitHub Actions runner of this mac (user ghrunner),
  xx ghrunner stop         stop it, or say whether it runs (status). Jobs for it wait in the queue
  xx ghrunner status       of GitHub until it is started
  xx ghrunner              a menu to choose one of the three
```

- One command with an argument, not three commands: `xx ghrunner start` gives `start` to the script as `${1}`.
- The runner is not in the defaults (another user, or another directory because the mac serves more
  repositories): set it in the command, in front of the call:

  ```
  GHRUNNER_DIR="/Users/ghrunner/actions-runner-myrepo" /bin/bash scripts/ghrunner.sh "\${@}"
  ```

- The project has no `xx.ts`: don't create one only for this, tell the user the direct calls
  (`/bin/bash scripts/ghrunner.sh ...`).
- Verify as the `xx` skill says (`--list`, `--gen ghrunner`).

# 4. The workflow

In the workflow (`.github/workflows/*.yml`) the job which should run on the mac gets the labels of the
runner instead of a runner of GitHub:

```yaml
    runs-on: [self-hosted, macOS, ARM64]
```

With a matrix whose `runs-on` is `${{ matrix.os }}`, the list is the value of `os` of that entry:

```yaml
          - target: aarch64-apple-darwin
            os: [self-hosted, macOS, ARM64]
```

Only the jobs which need it: the others stay on the runners of GitHub. Put a comment next to it saying that
the job waits until the runner is started (`xx ghrunner start`).

# Things the user has to know (say them once)

**Security.** A self-hosted runner executes the code of the workflow on the user's mac. In a public
repository a pull request from a fork must never start a job on it:

- look at the triggers of every workflow which uses the runner (`on:`). `push` is fine: only people with
  write access push. `pull_request` / `pull_request_target` on a job with `self-hosted`: warn the user and
  don't add the runner to that job until they decide
- repository Settings -> Actions -> General: require approval for workflows of fork pull requests

**It has to be running.** A job for the runner waits in the queue of GitHub until the runner is started,
and GitHub cancels it after 24 hours. Started with `scripts/ghrunner.sh start` it runs in the background
until `stop`, a restart of the mac (nothing starts it at login), or until it had no job for
`GHRUNNER_IDLE_MINUTES` (default 30) and stopped itself. So the habit is: start it, push. A sleeping mac
doesn't take jobs.

**No sudo in the jobs.** The user of the runner is a Standard user: a step which calls `sudo` waits at
`Password:` forever, until the timeout of the job cancels it (in the terminal of the runner `Password:`
shows up, the log of the job just stops). Look for such steps in the jobs you move to the runner. A known
one: `Swatinem/rust-cache` runs `sudo /usr/sbin/purge` on macOS when it saves the cache. Switch such a
step off on the runner (it keeps `~/.cargo` and other caches between jobs by itself):

```yaml
      - name: Cache cargo
        if: runner.environment == 'github-hosted'
        uses: Swatinem/rust-cache@v2
```

**What a job leaves behind.** The work directory of the runner is not cleaned between jobs, and tools a job
installs (toolchains, caches) stay in the home of `ghrunner`.

# Checking your work

- `bash -n scripts/ghrunner.sh` and `/bin/bash scripts/ghrunner.sh status < /dev/null` (no menu, no sudo:
  safe to run). `start` and `stop` ask for the password of the user: let the user try them
- the menu needs a terminal: let the user run `xx ghrunner` (or `/bin/bash scripts/ghrunner.sh`)
- after the workflow change is pushed: the job is picked up by the runner, `status` shows `busy=true`
