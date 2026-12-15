# Release of skills to https://github.com/stopsopa/skills - spec

This file is the spec of the whole system. It is no longer a template - nothing reads it.

## Purpose

Skills (directories with `SKILL.md`) are developed in this repository (stopsopa.github.io), scattered across it.
They are released to one place: https://github.com/stopsopa/skills - so they can be installed from there with
`npx skills add stopsopa/skills -s <name>`. That repository has its own github page
https://stopsopa.github.io/skills/ with the list of install commands and links.

## When

`.github/workflows/pipeline.yml` step "Release skills": only on `master` and only when commit message contains
`[skill]` or `[skills]`. It runs after build and tests.

## What `.github/skills-release.sh` does

Details and usage: `/bin/bash .github/skills-release.sh --help`

1. find all `SKILL.md` in this project, take all files from their directories, filter them with
   `.github/skills-release.gitignore`
2. clone stopsopa/skills, remove everything from it except `.git`
3. copy skill files under the same paths but with `_` added to the top directory:
   - `.agents/def/SKILL.md` -> `_.agents/def/SKILL.md`
   - `bash/hardlink/SKILL.md` -> `_bash/hardlink/SKILL.md`
4. generate `skills.json` in the root of stopsopa/skills - data for the github page (see below)
5. **last step of building the content**: copy everything from `.github/skills-release/` (hidden files too)
   to the root of stopsopa/skills, `RELEASE_COMMIT_SHA` in `<title>` of `index.html` is replaced with sha of the
   source commit (change of that sha alone doesn't count as a change in step 7)
6. generate `ls.txt` (report of all released files)
7. commit + push to `main` (no commit when nothing changed)

## `.github/skills-release/` - the way to control stopsopa/skills

Whatever is in `.github/skills-release/` lands as is in the root of https://github.com/stopsopa/skills.
Everything else there is wiped on every release, so this directory is the only place to change:

| file                                                 | role in stopsopa/skills                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------ |
| `.github/skills-release/README.md`                   | README.md of the repository (static, points to the github page)    |
| `.github/skills-release/index.html`                  | github page https://stopsopa.github.io/skills/                     |
| `.github/skills-release/gcp-css.css`                 | styles of the github page - gitignored, see below                  |
| `.github/skills-release/.github/workflows/pages.yml` | github actions of the repository - deploys the whole repo to pages |

`gcp-css.css` is not committed: `--dry-run`, `--run` and CI download it fresh from https://github.com/stopsopa/gcp-css
(env var `GCP_CSS_URL`) before copying this directory.

Add a new workflow there and it becomes a github action of stopsopa/skills after next release.
`skills.json` and `ls.txt` can't exist in that directory - they are generated (script fails then).

## `skills.json`

Generated in step 4, no sha / dates in it (otherwise every release would be a commit):

```json
{
  "repo": "stopsopa/skills",
  "branch": "main",
  "install": ["npx skills add stopsopa/skills -s bash-scripting -a claude-code universal -y"],
  "skills": [
    {
      "name": "hardlink",
      "dir": "_bash/hardlink",
      "sourceDir": "bash/hardlink",
      "sourceLink": "https://github.com/stopsopa/stopsopa.github.io/tree/master/bash/hardlink"
    }
  ]
}
```

## github page (`index.html`)

Plain html, no build. Loads `./skills.json` and:

- section "all skills present": `<script type="text/plain" id="commands-template">` with `[here]` placeholder,
  `[here]` is replaced with `install` from `skills.json`, result is shown in `<ace-editor>`
  (https://github.com/stopsopa/ace-editor-webcomponent, loaded from CDN)
- toggle above the editor adds / removes `-g` to every `npx skills add ...` line
- section "paths": list built from `skills`: `[name] - sourceDir` linking to this repository + link to the copy
  in stopsopa/skills
- static links (TLDR, other repositories with skills) are written directly in `index.html`

## One time setup

- stopsopa/skills: Settings -> Pages -> Build and deployment -> Source: **GitHub Actions**
  (procedure below)
- secret `SKILLS_TOKEN` in this repository: fine-grained token with **Contents: Read and write** and
  **Workflows: Read and write** for stopsopa/skills (Workflows is needed to push `.github/workflows/*`).
  Procedure below (the same is printed by `/bin/bash .github/skills-release.sh --help`).

### github pages of stopsopa/skills - enable

Has to be done by hand once - the workflow token (`GITHUB_TOKEN`) is not allowed to enable pages.

1. open https://github.com/stopsopa/skills/settings/pages
2. "Build and deployment" -> "Source": choose **GitHub Actions** (nothing else to save)
3. open https://github.com/stopsopa/skills/actions -> workflow "Pages" -> last (failed) run -> **Re-run jobs**
   (or "Run workflow" - it has `workflow_dispatch`)
4. when green: url is shown under the job `deploy` and in Settings -> Pages ("Your site is live at ...")
   -> https://stopsopa.github.io/skills/

Without it job `deploy` (step "Deploy to GitHub Pages") fails with:

```
Error: Creating Pages deployment failed
Error: HttpError: Not Found
...
Error: Error: Failed to create deployment (status: 404) with build version ... Ensure GitHub Pages has been enabled: https://github.com/stopsopa/skills/settings/pages
```

and https://stopsopa.github.io/skills/ shows github 404 "File not found" (address is then served by
the user site stopsopa.github.io, which has no `skills/`).

### `SKILLS_TOKEN` - create the token

`GITHUB_TOKEN` of the workflow can't push to another repository, so a personal token is needed.

1. open https://github.com/settings/personal-access-tokens/new (form "New fine-grained personal access token")
2. "Token name": anything, e.g. `skills-release`
3. "Description" (optional):
   `Used by .github/skills-release.sh in stopsopa/stopsopa.github.io pipeline to push skills to stopsopa/skills. Stored there as secret SKILLS_TOKEN.`
4. "Resource owner": `stopsopa`
5. "Expiration": up to you (after it expires the release fails on clone/push - generate new one)
6. "Repository access": "Only select repositories" -> select `stopsopa/skills`
7. "Permissions", tab "Repositories": click "Add permissions", tick **Contents** and **Workflows**, close the dropdown
8. change both rows from "Read-only" to **Read and write**
   ("Metadata: Read-only" is added automatically - leave it, tab "Account" - leave empty)
9. click "Generate token" at the bottom
10. copy the token (`github_pat_...`) - it is shown only once

Without **Workflows** the push fails with:

```
! [remote rejected] HEAD -> main (refusing to allow a Personal Access Token to create or update workflow `.github/workflows/pages.yml` without `workflow` scope)
```

Existing token missing it: https://github.com/settings/personal-access-tokens -> click the token -> "Edit" ->
add **Workflows: Read and write** -> "Update". The token value should stay the same (nothing to change in the secret),
if the push still fails generate new token and update the secret (below).

### `SKILLS_TOKEN` - set it as secret

1. open https://github.com/stopsopa/stopsopa.github.io/settings/secrets/actions/new
   (form "New secret" of stopsopa/stopsopa.github.io)
2. "Name": `SKILLS_TOKEN`
3. "Secret": paste the token
4. click "Add secret"

Nothing more for the pipeline: `.github/workflows/pipeline.yml` passes it to the script as env var `SKILLS_TOKEN`.
To replace an expired token: same page list -> `SKILLS_TOKEN` -> "Update" -> paste new value.

Locally the token is needed only for real release (`--run`):

```sh

SKILLS_TOKEN="github_pat_..." /bin/bash .github/skills-release.sh --run

```

List mode and `--dry-run` don't push, so they work without it.

## dev note

Test locally (no push; launches preview server of `__skills/` - http://localhost:8899/index.html,
port from env var `SKILLS_PREVIEW_PORT`; CTRL+C stops it and removes `__skills/`):

```sh

/bin/bash .github/skills-release.sh --dry-run

```
