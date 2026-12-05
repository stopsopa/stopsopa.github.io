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
   to the root of stopsopa/skills
6. generate `ls.txt` (report of all released files)
7. commit + push to `main` (no commit when nothing changed)

## `.github/skills-release/` - the way to control stopsopa/skills

Whatever is in `.github/skills-release/` lands as is in the root of https://github.com/stopsopa/skills.
Everything else there is wiped on every release, so this directory is the only place to change:

| file                                                  | role in stopsopa/skills                                               |
| ----------------------------------------------------- | --------------------------------------------------------------------- |
| `.github/skills-release/README.md`                    | README.md of the repository (static, points to the github page)       |
| `.github/skills-release/index.html`                   | github page https://stopsopa.github.io/skills/                        |
| `.github/skills-release/.github/workflows/pages.yml`  | github actions of the repository - deploys the whole repo to pages    |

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
- secret `SKILLS_TOKEN` in this repository: fine-grained token with **Contents: Read and write** and
  **Workflows: Read and write** for stopsopa/skills (Workflows is needed to push `.github/workflows/*`).
  Full procedure: `/bin/bash .github/skills-release.sh --help`

## dev note

Test locally (no push, pauses to inspect `__skills/`):

```sh

/bin/bash .github/skills-release.sh --dry-run

```
