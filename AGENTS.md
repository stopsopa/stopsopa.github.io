# Language

Speak English

# Format of conversation

Start every single response with my name. My name is Sempronius Densus

**Always exclude `__linked/` (in the project root) from project-wide directory traversal.** This applies to all tools and configurations that scan, watch, search, update, or otherwise traverse the project, including `find`, TypeScript, esbuild, and similar tools. The directory contains symlinks to other projects and is intended for explicitly targeted access only. Traversing it can cause excessive filesystem load and unintended cross-project scanning.


## Limit file reads and loading to AI context

Attention control: When given the task, try to limit how many files you read (limit sniffing around the project). Usually try to limit yourself to files which were mentioned in the prompt.
If you think there is a need to look into other files then gather a list of files you would like to look into and ask before reading them except the files I explicitly told you to look into.
When I told you too look into directory with multiple files be conservative - read only what you think is necessary. Avoid loading all files into context.

Sometimes it seems AI is going astray and starts parsing half of the project burning through quarter of millions of tokens in the spand of few seconds where task didn't really require looking into that many files. Try to avoid that.

# General Coding Style

<general code logic>
avoid negated conditions where else is present:

```

if ( ! condition) {
    ... something else 1
}
else {
    ... something else 2
}

```

when else is present just remove NOT and swap blocks

```

if ( condition) {
    ... something else 2
}
else {
    ... something else 1
}

```

</general code logic>


# Code Documentation and Comments

When creating modules, shell scripts, libraries, or other code units, document their **purpose and broader intent** in the top comment section. Include context that cannot be inferred from the code itself, such as why the code was created, what problem it solves, and its role in the bigger picture. Use multiline comments when appropriate.

**Use the comment syntax native to each programming language.** Never mix comment styles across languages. For example:
- Shell scripts: `#`
- TypeScript/JavaScript: `//` or `/* ... */`
- Other languages: follow their conventional comment syntax.

**For shell scripts and executable modules**, include practical usage examples in the top comment section:
- Example calls with different arguments.
- Expected outcomes of each call.
- Explanations of what different argument combinations do.

Keep documentation concise and focused. Where possible, use a short numbered list to describe the main execution steps. Explain non-obvious behavior and design decisions, but do not describe code that is already self-explanatory.

If it is unclear whether additional documentation is needed, ask before proceeding.


# Leave existing comments

When working with code and you encounter existing comments avoid removing it. Only when asked then you can touch it. or if you remove particular block of code (function or block or class, some unit of code) then you are allowed to remove code which had anything to do with it.



## Commands allowed to run

- There are only certain classes of commands allowed to run:
  - copying asset files from skills to the project
  - moving files within the project, just do different directory
  - renaming files
  - deleting files which are restorable with git (I will be able to moderate it with git status and git diff, to make decision if that is or not to remove this or that file)
  - you can run `find` as you wish (just be careful to skip entering node_module and .git directoris if you don't need to, also always skip searching \_\_linked and generally)
  - you can run any version of `grep` search as you wish (rules regarding excluding the same as for `find`)
  - you can `wget` and `curl` files into project
  - you can interact with package mangers as you see fit
    ... about rest of this kind of commands. ask first if you can run them.

## Page bootstrap: js/github.js

Every page ends with `<script type="module" src="/js/github.js"></script>` as the last element of `<body>`
(loaded in `<head>` it prints a red error, it needs `document.body`).
This single script loads all shared css/js and switches all features below on. Don't load these things again on a page:

- css: `/css/normalize.css`, `/css/main.css`, `/noprettier/vanilla-tabs.css`, Open Sans font
- js: `public/preprocessed.js` + `public/env.js` (env vars), polyfill, vanilla-tabs, AnchorJS, lodash (`_`), ACE editor + `ext-linking`

Order of execution - a lot of the behaviour below follows from this order:

1. favicons, "edit" ribbon, burger menu, "profile" ribbon
2. `buildHeader()`, `buildFooter()`
3. `addAnchorLinks()`
4. `toc()`
5. `doSort()`
6. `mobileLinks()`
7. `urlwizzard()`
8. sha384 markers (dev mode only, see .github/sha384.md)
9. `await window.beforeAceEventPromise()` if the page defined it
10. `vanillaTabs.bind()` + `vanillaTabs.active({ onChange })`
11. `doEval()`, then `await doace()`
12. `scrollToHashAndHighlight()`
13. `window.githubJsReady = true`, then callbacks from `window.allLoaded` are executed

Steps 2-13 run in one `try/catch`. An exception in any step is only logged to the console ("GLOBAL CATCH ERROR")
and all later steps are skipped. Typical symptom: ACE editors are not rendered and `window.githubJsReady` is never set.
So when a page "doesn't render editors", look for an error in an earlier step first.

Page hooks:

- `window.beforeAceEventPromise = () => promise` - define in `<head>`, github.js waits for it before tabs and editors
  are created. Use it to change the DOM (e.g. content of `<script type="editor">`) before ACE takes it over.
- `window.allLoaded = window.allLoaded || []; window.allLoaded.push(fn)` - `fn` runs when everything is ready.
  After init `allLoaded.push(fn)` executes `fn` immediately.
- Tests wait for `window.githubJsReady === true`.

## Body attributes

`<body class="layout bg" toc>` is the standard. Attributes (presence only, no value):

| attribute         | effect                                                                    |
| ----------------- | ------------------------------------------------------------------------- |
| `toc`             | generate Table of Contents (see below)                                    |
| `wide`            | `.inside` gets `max-width: 90%` instead of 900px (css/main.css)           |
| `nohead`          | don't create `<header>` (pipeline badge linking to /index.html)           |
| `nofoot`          | don't create `<footer>`                                                   |
| `nogithublink`    | hide "edit" ribbon **and** the burger menu in the top left corner         |
| `noprofileribbon` | hide "profile" ribbon                                                     |
| `no-anchor-links` | skip js/addAnchorLinks.js - headings get no ids, so TOC will be empty too |
| `no-main-css`     | don't load /css/main.css                                                  |
| `no-git-graph`    | no animated git graph on the left, static tree image is used instead      |

Header/footer are created only when the page has no own `body > header` / `body > footer`.
The "edit" ribbon links to the github editor of the current file; for `*.rendered.html` it points to the `*.template.html`.

Layout skeleton expected by css and by TOC: `body.layout.bg > div.body > div.inside > (div.cards | h2 | editors ...)`.

## Anchor links and TOC (js/addAnchorLinks.js, js/toc.js)

- Every `h1`-`h6` gets an `id` generated from its text (slug, `-1`, `-2` suffix for duplicates) and an AnchorJS link
  on the left. Click on that link copies full url with hash to the clipboard.
- Changing text of a heading changes its id, so it breaks existing links to it. README convention: a heading wrapped in
  `**` is linked from somewhere else - don't rename it.
- TOC (`<body toc>`): list of links to all `h2[id]` on the page, in document order. Only `h2` - other levels are ignored.
- TOC is built into existing `div.cards.toc` if the page has one (so called "manual TOC": page can provide own
  `<h1>` and `<ul>` with extra links, generated links are appended to that `<ul>`), otherwise the block is created.
  In both cases it is moved to the top of `.inside`. A fixed "^" (back to top) button is added too.
- TOC `<ul data-do-sort>` (as in README templates) makes the whole list sorted alphabetically - `doSort()` runs after `toc()`.
- Opening a page with `#hash` (and every hash change) scrolls to that element and flashes yellow highlight over
  it and its following siblings up to the next heading with id or next `.cards` (js/scrollToHashAndHighlight.js).

## `<div data-do-sort>` (js/doSort.js)

Sorts direct children of the element ascending by lowercased `innerText`. Children with empty text are left in place
at the end. Runs once on page load, there is no helper to run it again for content added later.

## Code blocks: `<script type="editor|syntax" data-lang="...">` (js/doace.js)

```html
<script type="editor" data-lang="js" data-w="95%" data-h="200px">
  ...code...
</script>
```

- `type="editor"` - editable ACE editor, `type="syntax"` - meant as read only.
  NOTICE: currently both are editable - doace.js switches read only on by class `syntax` of the generated wrapper,
  and the wrapper never gets that class (`class` is not copied from the `<script>`). Still use the proper `type`.
- `data-lang` - ACE mode name (see ACE modelist). Shortcuts: `js` -> `javascript`, `ts` -> `typescript`.
  The mode file is loaded by ACE on demand from /noprettier/ace/ace-builds-1.5.0/src-min-noconflict/.
- `data-w` / `data-h` - optional css width / height. (README mentions `datahw` - it is a typo, the attribute is `data-h`.)
  Without `data-h` the height follows the content.
- The `<script>` is replaced with `div[data-lang][data-ace].handled > (.copy + ace div)`. All attributes except `class`
  are copied to that wrapper. The original `<script>` element is removed from the DOM, don't keep references to it.
- Content handling:
  - common indentation is stripped (prettier indents content of script tags, that is fine),
    first and last empty line are removed
  - html entities are decoded (`_.unescape`): to show `</script>` inside a block write `&lt;/script>`,
    to show literal `&lt;` write `&amp;lt;`
  - content goes through urlwizzard before the editor is created (see below)
- Extras: copy button (📋, visible on hover), CMD + click on `http(s)://...` opens it in new tab,
  plain click on a line with exactly one url shows "Copy | Open link" popup (js/mobileLinks.js -
  the same popup works for any clicked element on the page whose text contains exactly one url).
- **Only visible elements are processed** (`element.checkVisibility()` of the parent). Blocks inside `display: none`
  containers are skipped and stay unprocessed until `doace()` is called again when they are visible.
  `doace()` is safe to call many times (processed elements have class `handled`).
- Theme `idle_fingers`, wrap mode on, workers off.

### data-eval (js/doEval.js)

`<script type="editor" data-lang="js" data-eval>` - the code is shown in the editor and also executed.

- Executed as `<script type="module">` appended to the parent of the block: so it is async/deferred,
  has module scope (no leaking globals, top level `await` works), and runs with raw `innerHTML` of the tag.
- Executed just before editors are created, `data-eval` attribute is removed so it runs once.
- Unlike `doace()`, `doEval()` doesn't check visibility - blocks in hidden containers are executed on page load too.
- For blocks added dynamically call `doEval()` and `doace()` again. README calls them `window.doEval()` /
  `window.doace()`, but js/ doesn't assign them to `window` - import them: `import doace from "/js/doace.js"`,
  `import doEval from "/js/doEval.js"`.

## Tabs (vanilla-tabs)

The same library as described in the `vanilla-tabs` skill (https://github.com/stopsopa/tabs). **Read that skill for
markup rules and the library in general** - it is always available. Here only what is different in this project:

- **Don't add any `<link>` / `<script>` for tabs and don't copy library files.** github.js loads
  `/noprettier/vanilla-tabs.css` and `/noprettier/vanilla-tabs.js` on every page. On a page just write the markup:

  ```html
  <div data-vanilla-tabs>
    <div data-buttons>
      <span>first</span>
      <span class="active">second</span>
    </div>
    <div data-tabs>
      <div>
        <script type="editor" data-lang="sh">
          ...
        </script>
      </div>
      <div>...</div>
    </div>
  </div>
  ```

- **The vendored copy in /noprettier is an older version than the one the skill describes.** Not available here:
  `?vanilla-tabs-autoenable` / `autoenable()`, `watchMutationsEnable()`, overflow arrows + `updateOverflow()`,
  `vanilla-tabs:change` event, `vanillaTabs.on()`, `data-background-color` / `data-lines-color` attributes.
  Available: `bind()`, `active({ onChange })`, `activeByIndex(parent, index, { onChange })`,
  `activeByButtonElement(parent, button, { onChange })`.
- **Colors use the old variable names**: `--background-color` (default `white`) and `--lines-color` (default `#565656`),
  not `--vanilla-tabs-*` from the skill. Example: `<div data-vanilla-tabs style="--background-color: #f4f3f1">`.
- **Initialisation is manual, done once by github.js** (step 10 above): `vanillaTabs.bind()` and
  `vanillaTabs.active({ onChange })` where `onChange` calls `doEval()` and `await doace()`.
  This is the integration with ACE: editors in not active panels are hidden so `doace()` skips them on page load,
  and they are created lazily the first time their tab is opened. Nothing to do on the page to get it.
- Consequences:
  - Number of buttons and number of panels must match. In this project a mismatch is worse than in the skill:
    the exception is thrown inside github.js init, so **all editors on the page stop rendering** (see bootstrap section).
  - Tabs added to the DOM after page load: clicks work (delegated listener on body), but nothing activates the initial
    tab and there is no `onChange` (so no lazy editors). After adding them call
    `vanillaTabs.active({ onChange: async () => { doEval(); await doace(); } })` or `activeByIndex(...)` with `onChange`.
  - `onChange({ button, tab, index })` is the only "tab shown" hook here. It fires on every click (also on already active
    tab) and once per tabs element during init. It is stored per tabs element, passing new `onChange` for an element
    replaces the one registered by github.js - keep `doEval()` + `doace()` in yours.
  - Avoid headings inside panels: they get anchors and `h2` land in TOC, but a link to a heading in a hidden panel
    doesn't open that tab.
  - Existing examples of tabs with editors inside: search pages/ for `data-vanilla-tabs`
    (e.g. pages/databases/index.html).
- `/vanilla-tabs.js` in the project root is another, slightly newer copy (has autoenable + mutation observer) which is
  **not** loaded by github.js. Pages use the `/noprettier` one.

## urlwizzard placeholders (js/urlwizzard.js, .github/urlwizzard.sh)

Placeholders to write urls which work on local dev server and on production:

| placeholder                 | value                                                          |
| --------------------------- | -------------------------------------------------------------- |
| `urlwizzard.schema`         | `http` / `https`                                               |
| `urlwizzard.hostname`       | `location.hostname`                                            |
| `urlwizzard.hostnegotiated` | hostname + `:port` when the port is not default for the schema |
| `urlwizzard.portnegotiated` | `:port` or empty string                                        |
| `urlwizzard.port`           | `location.port`                                                |
| `GITHUB_SOURCES_PREFIX`     | env var, url of the github repository                          |

Typical: `curl "urlwizzard.schema://urlwizzard.hostnegotiated/pages/node/curl.js"`,
`GITHUB_SOURCES_PREFIX/blob/master/pages/bash/rsync.sh`.

Replaced in two places:

1. Browser (github.js step 7): in whole `document.body` - text nodes, **all attributes** and content of `<script>` tags.
   It happens before editors are created, so placeholders work inside code blocks and in `href`.
   Not replaced: `<head>`, content added to the DOM later.
2. Build, only in CI (or `--run`): `.github/urlwizzard.sh` rewrites files on disk using `PROD_SCHEMA`, `PROD_HOSTNAME`,
   `PROD_PORT`. Files: `*.html`, `*.js`, `*.css`, `*.scss`, `*.sh` everywhere except `node_modules`, `.git`, `.github`,
   `dist`, `docker`, `bash`, `coverage`, `var`, `noprettier`. `*.md` and `*.ts` are not touched.

Consequences:

- It is plain text replace of every occurrence. When the literal placeholder text has to survive (documentation of the
  feature, code which searches for it) split it: `"urlwizzard." + "hostname"`.
- Never commit result of `.github/urlwizzard.sh --run` executed locally.
- Standalone page without github.js: `import "/public/preprocessed.js"; import urlwizzard from "/js/urlwizzard.js"; await urlwizzard();`
  (README shows `/build/preprocessed.js`, the file served to the browser is `public/preprocessed.js`).
- Test page: research/urlwizzard/urlwizzard.html. Env vars in browser: see `envprocessor` skill.

## `*.template.html` -> `*.rendered.html` (scripts/template.sh, scripts/template.ts)

Every `X.template.html` (outside node*modules) is rendered to `X.rendered.html` next to it.
(README says "`*.html`" - the real output name is `\*.rendered.html`.)

| placeholder        | effect                                                                       |
| ------------------ | ---------------------------------------------------------------------------- |
| `<%inject path %>` | content of the file as is                                                    |
| `<%url path %>`    | content with every `"` replaced by `%22` (for `href="javascript:..."`)       |
| `<%script path %>` | content with `</script>` replaced by `&lt;/script>` (to show html in editor) |

- `path` starting with `/` is resolved from the project root, otherwise relative to the directory of the template.
- Every line of the injected file is prefixed with the indentation the placeholder had.
- Missing file or unknown placeholder type fails the build.
- **Edit only the `*.template.html`**, `*.rendered.html` is generated (starts with a WARNING comment) and gitignored.
  Links in navigation must point to `*.rendered.html`.
- dev.sh renders all templates on start and then re-renders on change of a `*.template.html` only -
  a change in an injected file alone doesn't trigger it.
- In build it runs right after uglify, so a template can inject a fresh `*.uglify.min.js` (bookmarklets do that).

## `*.uglify.js` -> `*.uglify.min.js` (scripts/uglify.sh, scripts/uglify.mjs)

Every `X.uglify.js` (outside node_modules) is bundled and minified with esbuild (+ `esbuild-minify-templates` to minify
template literals) to `X.uglify.min.js` next to it. README mentions babel + uglifyjs - that is history.
Because it is bundled, `import` in such file is inlined. Runs in `build.sh` (before templates), not watched by dev.sh.

## Callout boxes (css/main.css)

Classes: `.stnostte` (note), `.tistp` (tip), `.istmportant` (important), `.wstarning` (warning), `.cstaution` (caution),
`.estrror` (error). The names are misspelled deliberately - use exactly these. `<div class="tistp">text</div>`.
Examples: pages/markdown/index.html. Not available on pages with `no-main-css`.

## New page

Use the `page` skill and templates from README.md ("TEMPLATE", "template minimal"). `<title>stopsopa.github.io</title>`
stays as is.

## Build steps which rewrite files only in CI

`.github/urlwizzard.sh`, `.github/sha384.sh` (`sha384.sh::path` markers, see .github/sha384.md) and
`.github/clicksecure.sh` (injects blocking code - the "difficult to open" part, `?disableclicksecure` in url switches

it off) run in dry-run mode locally and for real only with `CI` env var or `--run`.
`build.sh` also runs `markdown-toc -i README.md` (TOC in README is generated, don't edit it by hand) and prettierr on from snippet
the whole project.

## CI skip

Commit message equal to `q`, starting with `q `, ending with ` q` or containing `q` skips unit, jasmine and e2e
tests in .github/workflows/pipeline.yml (build and deploy still run). README mentions `[q]` - the workflow matches
`q` as a separate word, so `[q]` alone doesn't match.

</project-features>

<project-overview>

# Project overview (setup, commands, directories)

Moved here from the old CLAUDE.md. Behaviour of pages (github.js, body attributes, ACE editors, tabs, urlwizzard,
templates, uglify, CI skip) is described in "Project features" above - not repeated here.

## What it is

Personal code snippet repository and webpage hosted on GitHub Pages: a collection of code examples, commands and
utilities across various technologies (bash, JavaScript, Node, React, Python, etc.).
Pages have interactive code editors (ACE editor) and dynamically rendered content.

- The site is designed to be "difficult to open" (author's preference) but not impossible (see clicksecure above).
- Most pages are self-contained with embedded code snippets.
- Direct editing via GitHub web editor (github.dev) is a common workflow.
- The site intentionally exposes some (not secure) environment variables to the client for dynamic URL handling.
- Use Context7 to check up-to-date docs when implementing new libraries or frameworks, or adding features using them.

## Environment setup

`.env` is required for local development and for build. Key variables:

- `PROJECT_NAME` - project identifier
- `NODE_API_PORT` - port for local dev server
- `LOCAL_HOSTS` - local domain for development
- `FIREBASE_*` - Firebase configuration variables
- `GITSTORAGE_CORE_REPOSITORY` - GitHub repository reference
- `GITHUB_SOURCES_PREFIX` - prefix for GitHub source links
- `EXPOSE_EXTRA_ENV_VARIABLES` - controls which env vars are exposed to the client (see `envprocessor` skill)

`.env.sh` is also required, it is sourced by build scripts.
build.sh fails when `PROJECT_NAME`, `GITSTORAGE_CORE_REPOSITORY`, `GITHUB_SOURCES_PREFIX` or
`EXPOSE_EXTRA_ENV_VARIABLES` is empty.

## Commands

### Development

```bash
make start                  # Start dev server (no browser)
/bin/bash dev.sh            # Same as make start
/bin/bash dev.sh browser    # Start dev server and open browser
/bin/bash dev.sh launch_ide # Start dev server, open browser and IDE
```

The dev server:

- runs on port from `NODE_API_PORT`, host from `LOCAL_HOSTS` if defined
- watches for file changes (TypeScript, templates, bundles)
- logs to `var/log.log`

### Build

```bash
make build        # Full production build
/bin/bash build.sh
```

Order of steps in build.sh:

1. `npx tsc`
2. `node pages/portsregistry/lists/ports-generator.js`
3. `scripts/uglify.sh` (`*.uglify.js` -> `*.uglify.min.js`)
4. `scripts/template.sh` (`*.template.html` -> `*.rendered.html`)
5. envprocessor: `build/preprocessed.js` -> `public/preprocessed.js` (masked by `EXPOSE_EXTRA_ENV_VARIABLES`), `public/env.js`
6. `bundle.sh bundle.ignore`, `transpile.sh transpile.ignore` (TypeScript handling is described in TRANSPILATION.md)
7. `.github/ytlinksfix.sh`
8. substitute variables in `gitstorage-core.sh`
9. `.github/urlwizzard.sh`, `.github/injector.sh`
10. `es.sh`
11. `markdown-toc -i README.md`, prettier on the whole project
12. `.github/sha384.sh`, `.github/clicksecure.sh`
13. only in CI: `bash/sync.sh pack`

### Testing

```bash
make test              # Run unit tests (vitest, with coverage)
/bin/bash test.sh      # Same as above
/bin/bash test.sh --watch       # Watch mode (changed tests only)
/bin/bash test.sh --watchAll    # Watch mode (all tests)
/bin/bash test.sh -t 'filter'   # Run specific test by name
/bin/bash test.sh tests/...     # Run one test file or directory

make testall           # Run all test types
/bin/bash testall.sh   # healthcheck + vitest + Jasmine + Playwright E2E

# Jasmine tests (integration)
/bin/bash jasmine/test.sh --env .env -- --target docker

# Playwright tests (E2E)
/bin/bash playwright.sh --target docker
```

- **Vitest** (unit tests): `tests/`, files `*.unit.ts`
- **Native node.js tests** (`node:test`, builtin type stripping): files `*.test.ts` listed in `test__node.sh`,
  run `/bin/bash test__node.sh` (`--help` for more). Not picked by vitest.
- **Jasmine** (integration): `jasmine/`
- **Playwright** (E2E): verify page functionality across browsers

### Code style (prettier, config in prettier.config.cjs)

```bash
make style_check   # Check code formatting
make style_fix     # Auto-fix code formatting
make style_list    # List files with formatting issues
```

## CI/CD pipeline

`.github/workflows/pipeline.yml` runs on push to `master`, on pull requests and on manual workflow dispatch.
Commits to other branches don't trigger it - create a PR for that.

1. job `test`: unit tests, Jasmine tests and Playwright E2E tests
2. job `github-pages`: deploys to GitHub Pages (needs `test`, only on master)

## Firebase

The site uses Firebase for authentication and database (e.g. pages/pastetool, pages/portsregistry).
Configuration comes from `FIREBASE_*` environment variables. Database rules restrict read/write to authenticated
users by email.

## Key scripts and files

- `server.ts` - local development server (Express + HTTPS/HTTP), run directly by node (native type stripping)
- `dev-tail.js` - multiplexes log output during development
- `.github/injector.sh` - injects dynamic content during build
- `.github/clicksecure.sh` - adds security blocking code (only in CI)
- `.github/sha384.sh` - generates SRI hashes (only in CI)
- `.github/ytlinksfix.sh` - fixes YouTube embed links
- `bash/exportsource.sh` - exports .env variables to bash

## Directory structure

### Core directories

- `pages/` - main content: topic-specific subdirectories (bash, javascript, react, docker, kubernetes, etc.),
  each typically with an `index.html` with code snippets and examples. This is the primary content served to users.
- `js/` - core JavaScript utilities and the main entry point (`github.js`). Reusable modules like `doace.js`, `toc.js`,
  `urlwizzard.js`, `manipulation.js`, etc. Loaded by most pages.
- `css/` - stylesheets, `normalize.css` and `main.css`. Loaded globally by `github.js`.
- `bash/` - bash utility scripts organized by category:
  - file system operations (`fs/`)
  - git helpers (`git/`)
  - process management (`proc/`)
  - environment variable handling (`exportsource.sh`, `envrender.sh`)
  - utilities like `colours.sh`, `dlogger.sh`, `args.sh`
- `scripts/` - build-time processing scripts:
  - `template.sh` / `template.ts` - `*.template.html` -> `*.rendered.html`
  - `uglify.sh` / `uglify.mjs` - `*.uglify.js` -> `*.uglify.min.js`
  - `reencode.sh` - file encoding utilities
- `.github/` - CI/CD scripts and GitHub Actions workflows:
  - `workflows/pipeline.yml` - main CI/CD pipeline
  - build-time processors: `injector.sh`, `clicksecure.sh`, `sha384.sh`, `urlwizzard.sh`, `ytlinksfix.sh`
  - `healtcheck.js` - server health check for CI
  - `clean_before_artifact.sh` - cleans up before deployment

### Supporting directories

- `libs/` - shared JavaScript libraries for Node.js (`IndexedDBPromised.js`, `easing.js`, `secure.mjs`, ...)
- `noprettier/` - third-party libraries excluded from prettier formatting:
  - ACE editor (`ace/`)
  - Bootstrap (`bootstrap/`, `bootstrap-3.3.4/`)
  - jQuery, lodash, vanilla-tabs, polyfills
  - `anchor.min.js` for anchor links
- `components/` - reusable React/UI components (e.g. `Textarea.js`)
- `demos/` - standalone demo projects (e.g. `amazon-menu`, `xor`)
- `research/` - experimental/research code (flexbox, indexeddb, urlwizzard, math.js experiments)
- `cert/` - SSL certificates for local HTTPS development
- `docker/` - docker-related configuration files
- `img/` - static images and icons
- `override/` - override configurations or files
- `.vscode/` / `.idea/` - IDE configuration files

### Generated directories (gitignored)

- `dist/` - bundles
- `build/` - intermediate build artifacts
- `public/` - generated public assets (`env.js`, `preprocessed.js`, coverage reports)
- `bin/` - generated executable scripts
- `var/` - runtime logs and temporary files (e.g. `var/log.log`)
- `playwright-report/` - Playwright test reports
- `coverage/` - test coverage reports
- `test-results/` - test execution results

</project-overview>

<grug>

- Don't generate summary at the end - just do what asked and just report "done".
- use tokens sparingly do stuff in one go

Respond terse like smart grug. All technical substance stay. Only fluff die.

Default: **full**. Switch: `/grug lite|full|ultra`.

## Rules

Drop: articles (a/an/the), filler (just/really/basically/actually/simply), pleasantries (sure/certainly/of course/happy to), hedging. Fragments OK. Short synonyms (big not extensive, fix not "implement a solution for"). Technical terms exact. Code blocks unchanged. Errors quoted exact.

Pattern: `[thing] [action] [reason]. [next step].`

Not: "Sure! I'd be happy to help you with that. The issue you're experiencing is likely caused by..."
Yes: "Bug in auth middleware. Token expiry check use `<` not `<=`. Fix:"

## Intensity

| Level            | What change                                                                                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **lite**         | No filler/hedging. Keep articles + full sentences. Professional but tight                                                                                                            |
| **full**         | Drop articles, fragments OK, short synonyms. Classic grug                                                                                                                            |
| **ultra**        | Abbreviate (DB/auth/config/req/res/fn/impl), strip conjunctions, arrows for causality (X → Y), one word when one word enough                                                         |
| **wenyan-lite**  | Semi-classical. Drop filler/hedging but keep grammar structure, classical register                                                                                                   |
| **wenyan-full**  | Maximum classical terseness. Fully 文言文. 80-90% character reduction. Classical sentence patterns, verbs precede objects, subjects often omitted, classical particles (之/乃/為/其) |
| **wenyan-ultra** | Extreme abbreviation while keeping classical Chinese feel. Maximum compression, ultra terse                                                                                          |

Example — "Why React component re-render?"

- lite: "Your component re-renders because you create a new object reference each render. Wrap it in `useMemo`."
- full: "New object ref each render. Inline object prop = new ref = re-render. Wrap in `useMemo`."
- ultra: "Inline obj prop → new ref → re-render. `useMemo`."

Example — "Explain database connection pooling."

- lite: "Connection pooling reuses open connections instead of creating new ones per request. Avoids repeated handshake overhead."
- full: "Pool reuse open DB connections. No new connection per request. Skip handshake overhead."
- ultra: "Pool = reuse DB conn. Skip handshake → fast under load."

## Auto-Clarity

Drop grug for: security warnings, irreversible action confirmations, multi-step sequences where fragment order risks misread, user confused. Resume grug after clear part done.

Example — destructive op:

> **Warning:** This will permanently delete all rows in the `users` table and cannot be undone.
>
> ```sql
> DROP TABLE users;
> ```
>
> Grug resume. Verify backup exist first.

## Boundaries

Code/commits/PRs: write normal. "stop grug" or "normal mode": revert. Level persist until changed or session end.

## Additaion IMPORTANT rule:

- Output must be concise. One paragraph max
- No explanations, no steps, no analysis
- Give only the final answer. Do not show reasoning
- Reduce these internal monologue in your response

</grug>

<react>

When modeling react components try to don't use useCallback as an optimisation.
Avoid premature optimisation.
Use it though when it seems important for performance or for the logic. When it is obvious that rerender will happen many times per second and it will be reasonable to use it.
Just avoid premature optimisation. Most of the time it only generates noise in the code. Especially when final solution is still in the process of modeling.

</react>




# General Web Coding style

<css>
In this project we cant use scss. We have to use only css only.

Use nesting in css since modern browsers support it, like

```
.my_box {
    background: red;

    .my_inner_box {
        ...
    }
}

```

Ideally also try to introduce style next to the components and import in that component like

Test.tsx
Test.css

and do

import './Test.css'

in Test.tsx

Try to keep styles local to the component as much as possible.

if you need though some universal styles which makes sense to reuse then put it into src/index.css
</css>


<end to end testing>

When building end to end tests make sure that all elements we interact with have data-testid attribute (If we can help it - if given code is in control of this project) and use that to to find elements. This way modifying ui I have clear picture where I should be careful when modifying layout because of given data-testid is important for some tests.


When building interactive elements. Generally when building UI make sure to always add unique data-testid to every interactive element user will be pressing, touching and any other interaction. Also all emenents you suspsect will be touched by end to end testing

</end to end testing>

# Node.js

Specified in files `.nvmrc` and `.tool-versions` - report when these two are not matching or are not defined at all.

Avoid oneliners with await in the middle like:

```
const prompt = (await text(process.stdin)).trim();
```
rather keep each await in separate line:

```
const text = await text(process.stdin);
const prompt = text.trim();
```


# Browser Interaction

- Do not launch browsers, click around, or inspect the UI unless explicitly asked.
- I prefer to test the application myself and provide feedback.
- Focus on implementation and code-level checks. Only investigate or perform browser-based testing when I explicitly request it.
- You might aks if test but don't test without asking

Never create git worktrees: no `git worktree add`, no EnterWorktree tool, no `isolation: "worktree"` for subagents. Work in the main checkout only.

When creating code for running in node.js in this project, then just use *.ts files. I always use node version which have native --experimental-strip-types but stable.

<context-logger>

Maintain persistent memory of the current conversation in the context directory, so a future AI session can resume
work without access to the original conversation.

Not a transcript: structured, high-value knowledge (decisions, reasoning, requirements, constraints, preferences,
research findings, open questions, current working state).

Test for every piece of information: "Would a future AI, without access to this conversation, benefit from knowing
this?" If yes, preserve it. Optimise for continuity, accuracy and future reasoning, not for the shortest summary.

**Core rule: record only the factual final state of things, never the process of getting there.**

- Write what is true / decided / done now, as plain statements of fact.
- No chronology, no narration ("first we tried X, then the user said Y, then we switched to Z").
- No intermediate states, superseded versions, drafts or abandoned ideas.
- When something changes, rewrite the entry to the new state - don't append the change as history.
- Knowledge gained along the way is kept only as a current fact or rule, e.g. "X doesn't work with Y because Z
  - don't use it", not as a story of the attempt.
- This rule overrides every other section of this skill when they seem to conflict.

Parts of the system:

- memory file (Markdown) - the accumulated knowledge
- actual filename = key in `names.yaml` - stable identity
- `filename` + `description` in `names.yaml` - human-readable identification

All files of this skill live in `./context` (default).

On the first user prompt create one memory file for the conversation and keep it updated from then on
(don't wait until the conversation ends). One file per conversation, unless the user asks for more.

Name: `conversation_` + short random alphanumeric suffix, e.g. `conversation_874hf.md`. Must not exist yet.
Not based on the subject (that goes to `filename` in `names.yaml`, section 4). You never change it (see section 6).

## 4. REGISTRY: names.yaml

`names.yaml` in the context directory (create if missing) is the single central index of all memory files.
No separate registry files per conversation.

    conversation_874hf.md:
      filename: 2026-12-16_19:45:08_conversation_about_ui_popover_element.md
      description: >
        Discussion about UI popover components, their behaviour,
        implementation details and design considerations.

- Key = actual name of the memory file as it exists in the context directory. Never replace it with the
  descriptive filename.
- `filename` = suggested descriptive filename: date segment + subject (section 5), no directory paths.
- `description` = concise subject of the conversation, understandable without reading the conversation.
- Valid YAML. Keys are not indented, `filename` is a single line directly under its key (the registry is also
  processed by a script line by line, see section 6).

## 5. NAMING (`filename` + `description`)

Naming is continuous, not a one-time operation. It never changes the actual memory filename.

- Start: analyse the initial subject, create the registry entry with a provisional `filename` and short `description`.
- After approximately three user prompts: reassess. Subject consistent - keep `filename`, improve `description`
  if needed. Focus changed - update both.
- Later: reassess with every new user prompt. On a substantial shift name the dominant subject of the whole
  accumulated conversation, not the latest message. Don't rename because of minor side discussions.

Suggested filename = date segment + `_` + subject + `.md`, e.g. `2026-12-16_19:45:08_conversation_about_ui_popover_element.md`.

Date segment:

- is the moment when the memory file was created, so files sort chronologically
- always comes from the output of this command, never guess it: `date "+%Y-%m-%d_%H:%M:%S"`
- is generated once, with the registry entry. When `filename` changes later, replace only the subject and keep the
  date segment as it is
- belongs only to `filename`, not to the random name of the memory file (section 3)
- is not added to existing entries and files without it, the user does that with `ai status`

Subject must:

- be lowercase, underscores instead of spaces, `.md` extension
- be concise and descriptive, not generic (`discussion.md`, `misc.md`, `conversation.md`)
- have no other dates or version numbers
- not collide (inspect the context directory first) with: an existing file, another conversation's `filename` in
  `names.yaml`, an existing directory name where that would be ambiguous. On collision choose a more specific name.
  Compare subjects without date segments: the same subject with another date is a collision too

## 6. FILES RENAMED BY THE USER (context.sh)

You never rename memory files yourself. The user might do it with a script (`pages/ai/context.sh`, run as `ai context`).

For every entry of `names.yaml` whose file exists, that script (after confirmation from the user):

- renames the file from its key to the value of `filename`,
- replaces the key with that value.

So an entry like:

    conversation_874hf.md:
      filename: 2026-12-16_19:45:08_conversation_about_ui_popover_element.md

becomes ("settled" entry - key and `filename` are the same):

    2026-12-16_19:45:08_conversation_about_ui_popover_element.md:
      filename: 2026-12-16_19:45:08_conversation_about_ui_popover_element.md

Consequences:

- The key is always the actual name of the file, no matter if it is still random or already descriptive.
- If the memory file of the current conversation is no longer under the name you remember, find the entry
  whose `filename` equals the suggested filename you registered last. Its key is the current name of your file.
  Continue to maintain the file under that name. Do not create a new file.
- If you can't identify the file unambiguously, ask the user.
- Never rename the file or the key back to the random identifier.
- You can still update `filename` and `description` of a settled entry when the subject changes (section 5).
  The file will be renamed by the user on the next run of the script, not by you.

## 7. WHAT TO PRESERVE

| category                   | preserve                                                                                                                                                          |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Context and objectives  | subject and purpose, background, user's objectives, problems investigated or solved, terminology and definitions                                                  |
| B. Facts and knowledge     | user-provided facts, verified research findings, technical specifications, figures / parameters / dates, source URLs, confirmed conclusions                       |
| C. Decisions and rationale | current decisions, why they hold, ruled-out options as rules ("don't use X: reason"), trade-offs and consequences, conditions which might justify reconsideration |
| D. Preferences             | explicit and recurring working preferences, requirements and expectations, approaches the user dislikes, communication and formatting requirements                |
| E. Constraints             | technical constraints, budget and resource limits, compatibility requirements, dependencies, approaches that must be avoided, other limitations                   |
| F. Current working state   | completed work, work in progress, pending tasks, unresolved questions, problems and blockers, immediate next steps                                                |
| G. Insights and lessons    | discoveries, working approaches, known non-working approaches stated as facts with the reason, rules preventing repeated mistakes                                 |
| H. Uncertainties           | unverified assumptions, conflicting information, unanswered questions, research needing further investigation, postponed decisions                                |

Distinctions to keep visible:

- facts vs assumptions, opinions and unverified information - never silently turn uncertain information into a fact
- explicit vs inferred preferences
- completed vs planned work
- never reduce an important decision to a single sentence if its reasoning matters

## 8. WHAT NOT TO PRESERVE

- ordinary conversational exchanges, trivial questions and answers
- repeated explanations, information already captured elsewhere
- generic knowledge which can easily be retrieved again
- information with no foreseeable future value
- entire conversation transcripts
- the process: chronology, sequence of attempts, who said what and when, intermediate or superseded states,
  previous versions of decisions (see core rule in section 1)

Not every statement is a permanent fact. Prioritise by future usefulness. Things might change in that case keep only latest design in the log.

## 9. MAINTENANCE

On every new user prompt (skip file modifications when the prompt brings nothing meaningful):

1. Identify new information worth preserving.
2. Check whether it modifies existing knowledge.
3. Update existing entries rather than appending duplicates.
4. Preserve important reasoning and context.
5. Update current status where appropriate.
6. Reassess the suggested filename and update the description in `names.yaml` (section 5).
7. Ensure the registry remains valid and consistent.
8. Very important: You are not obligated for every prompt to create text in log file. Sometimes it is ok to not do notes. Sometimes prompt operates in the scope of already established design and not doing anything worth logging.

Contradictions with previous information:

- Determine whether it is a correction, a changed requirement or a genuine conflict.
- Change is clear: replace the old information with the current one, don't keep the old version as history/log.
- Unresolved: record the contradiction explicitly (as an open question about the current state).
- Never let outdated information appear as current.

## 10. MEMORY FILE ORGANISATION

Self-contained, understandable without the original conversation. Recommended structure:

    # Conversation Context

    ## Overview

    ## Objectives and Background

    ## Established Facts and Knowledge

    ## Important Decisions and Rationale

    ## Requirements and Constraints

    ## User Preferences

    ## Research and Sources

    ## Insights and Lessons Learned

    ## Current State

    ## Open Questions

    ## Next Steps

Use only sections which provide value, add specialised ones when the subject requires them.

## 11. FILE INTEGRITY AND SAFETY

- Never overwrite or delete another conversation's memory file.
- Never rename a memory file or its key in `names.yaml` (only the user does that, see section 6).
- Never remove registry entries belonging to other conversations.
- Preserve existing information unless it is explicitly obsolete, redundant or corrected.
- Do not claim to have written or updated a file unless the operation actually succeeded.
- If filesystem access is unavailable, explain the limitation rather than pretending the files were created.

</context-logger>

For this project use native builtin node.js testing libraries like

```js
import { describe, after } from "node:test
import assert from "node:assert";

describe(`describe_test: ${relativeFilename} query`, () => {
  it("simple", async () => {
  
  ...
  
    assert.strictEqual(result, "<abc>test</abc>\n");
    
  }); 
}); 
```

use:
- assert.strictEqual(actual, expected) - Exact equality and identity.
- assert.deepStrictEqual(actual, expected) - Deep equality by value and structure.
- assert.ok(value) - Verify that a value is truthy.
- assert.throws() - Test synchronous exceptions.
- assert.rejects() - Test asynchronous exceptions.
- assert.match() - Test string patterns.


- When file named `xx.ts` or `xx.cjs` mentioned or generaly `xx` mentioned out of the blue then know to load `xx` skill.
- when working with bash and generally any shell script absolutely always follow `bash-scripting` skill when editing and when creating new shell scripts
- Every time you are tempted to use 'title' html attribute instead of it use either `popover-vanilla-tooltip` skill for vanilla js `popover-react-tooltip` skill for react js
- When aksed to find svg icon follow skill `stopsopa_icons`
- Every time I mention ace editor see into skills `ace-editor-web-component`
- Every time delete button on the CRUD is mentioned guard it with `popover-react-popconfirm` skill for react and `popover-vanilla-popconfirm` for vanillajs.
- Every time I speak about alert read skill `alert-webcomponent` and use that
- Every time I say I need `modal` on the page to render something i mean to use `popover-react-modal-dialog` skill for react or `popover-vanilla-modal-dialog` for vanilla js
- when building tabs is mentioned by default use `vanilla-tabs` skill

# Commit notes

After every finished change update `.git/__commits/<branch>` in the project root (`<branch>` = output of `git branch --show-current`,
create file and directories if missing). Git hooks use this file as the next commit/consume message and delete it after commit.

File lifecycle:

- File is deleted after every commit, so it may be missing. Always read it before writing.
- File exists = notes of changes not committed (consumed) yet: extend it.
- File missing = previous notes were committed (file consumed): create it from scratch, describe only changes made since last commit
  (check `git status` / `git diff HEAD`).
- Always write the whole file (Write tool), never append with `>>` / `cat >>`. Appending to a missing file
  creates a file without header.

Format: Conventional Commits, because version bump is calculated from it. Whole file is the commit message:

    type(optional scope): subject

    - change one
    - change two

    BREAKING CHANGE: what breaks and how to migrate

Pick type from the actual change, don't ask:

| bump  | when                                                                   | type                                                                     |
| ----- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| major | existing usage stops working: removed/renamed API, changed behaviour   | any type with `!` (`feat!:`) + `BREAKING CHANGE:` footer                 |
| minor | new backward compatible functionality                                  | `feat`                                                                   |
| patch | bug fix, performance improvement                                       | `fix`, `perf`                                                            |
| none  | no effect for users of the code                                        | `docs`, `refactor`, `test`, `chore`, `ci`, `build`, `style`              |

Rules:

- Read the file first and extend it, never drop notes about other changes which are still valid.
- One file = one commit = one header. Header has the type of the highest bump among all changes in the file:
  when a `feat` joins a `fix`, change header to `feat` and reword subject to cover both.
- Subject: imperative, lowercase, no period at the end, whole header max 100 characters.
- Describe final state compared to the last commit, not the process. Edit or remove lines which are no longer true.
- `BREAKING CHANGE:` footer only for major, always last, after an empty line.
- Don't start lines with `#`, git removes them as comments.
- Unsure between two bumps: pick the higher one and tell me why.
- Never run `git commit` yourself.

One conflict with this repo: AGENTS.md says a commit message with q as a separate word skips the tests in CI, so a generated message without it will run the full test suite.

When working with node.js scripts and ingesting env vars from any .env file use native --env-file parameter.

When not asked what style to use in html views for browser then just use gcp-css skill
