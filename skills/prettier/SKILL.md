---
name: prettier
description: Skill for configuring prettier in project
license: GPL-2.0-only
metadata:
  author: stopsopa
  version: "1.0.0"
  website: https://github.com/stopsopa/prettier
  created: "2026-11-30 23:00:50"
---

# Configure Prettier

## 1. Detect package manager

Inspect the project to determine which package manager it uses.

Check existing lockfiles:

- `pnpm-lock.yaml` - pnpm
- `yarn.lock` - yarn
- `package-lock.json` - npm

If the package manager cannot be determined confidently, ask the user instead of guessing.

Install Prettier as a development dependency:

```bash

# pnpm
pnpm add -D prettier

# npm
npm install -D prettier

# yarn
yarn add -D prettier

```

... where pnpm is prefered

Do not install Prettier globally.

## 2. Choose configuration format

Prefer a JavaScript or TypeScript configuration with an explicit module-system extension.

Inspect:

- `package.json` and its `type` field.
- The project's Node.js version requirements (`engines`, `.nvmrc`, `.node-version`, etc.).
- Whether the project already uses TypeScript.

Choose one of the following formats.

### Option A: TypeScript + ESM

**File: `prettier.config.mts`**

Use when:

- The project uses TypeScript.
- You prefer ES module syntax.
- The project supports the Node.js requirements for TypeScript configuration files.

```ts
import type { Config } from "prettier";

const config: Config = {
  printWidth: 120,
  overrides: [
    {
      files: "*.svg", // https://stopsopa.github.io/pages/node/index.rendered.html#prettier-setup
      options: {
        parser: "html",
      },
    },
  ],
};

export default config;
```

The `.mts` extension explicitly identifies the file as an ES module, regardless of the project's `package.json` type.

### Option B: TypeScript + CommonJS

**File: `prettier.config.cts`**

Use when:

- The project uses TypeScript.
- You prefer CommonJS module syntax.
- The project supports the Node.js requirements for TypeScript configuration files.

```ts
import type { Config } from "prettier";

const config: Config = {
  printWidth: 120,
  overrides: [
    {
      files: "*.svg", // https://stopsopa.github.io/pages/node/index.rendered.html#prettier-setup
      options: {
        parser: "html",
      },
    },
  ],
};

module.exports = config;
```

The `.cts` extension explicitly identifies the file as CommonJS, regardless of the project's `package.json` type.

### Option C: JavaScript + ESM

**File: `prettier.config.mjs`**

Use when:

- You want the broadest compatibility.
- You don't need TypeScript for the configuration.
- You want to avoid depending on the project's module system.

```js
/** @type {import("prettier").Config} */
const config = {
  printWidth: 120,
  overrides: [
    {
      files: "*.svg", // https://stopsopa.github.io/pages/node/index.rendered.html#prettier-setup
      options: {
        parser: "html",
      },
    },
  ],
};

export default config;
```

The `.mjs` extension explicitly identifies the file as an ES module, regardless of the project's `package.json` type.

## 3. TypeScript configuration requirements

Prettier TypeScript configuration support requires Node.js >= 22.6.0.

Before Node.js 24.3.0, Node.js requires the `--experimental-strip-types` flag to execute TypeScript configuration files.

If these requirements are not met, choose `prettier.config.mjs` instead.

Do not choose `.mts` or `.cts` just because the project uses TypeScript. The configuration itself does not need to be TypeScript.

## 4. Configuration selection priority

Use this decision process:

1. If TypeScript configuration is preferred and supported:
   - ESM project: `prettier.config.mts`
   - CommonJS project: `prettier.config.cts`
2. Otherwise, use `prettier.config.mjs`.

The explicit extensions make the configuration independent of `package.json`'s `"type"` field.

Avoid `prettier.config.js` and `prettier.config.mts` when the goal is to create a configuration that works independently of the project's module system.

## 5. Existing configuration

Before creating a configuration:

- Check whether a Prettier configuration already exists.
- Do not create multiple competing Prettier configuration files.
- If a configuration exists, inspect it and update it only when necessary.
- Preserve existing formatting preferences unless the user requests changes.

## 6. Verify configuration

After creating the configuration, verify that Prettier can load it:

```bash
npx prettier --check .
```

If verification fails, investigate the error and fix the configuration rather than silently ignoring it

# xx skill

If xx.ts is present (see xx skill) then register these commands in it:

```
    [`style:check`]: {
      command: `
set -e
./node_modules/.bin/prettier --config prettier.config.mts --check .
      `,
      confirm: false,
    },
    [`style:fix`]: {
      command: `
set -e

cat <<EEE

./node_modules/.bin/prettier --config prettier.config.mts --write .

EEE
./node_modules/.bin/prettier --config prettier.config.mts --write .
`,
      confirm: false,
    },
    [`style:list`]: {
      command: `
set -e
./node_modules/.bin/prettier --config prettier.config.mts --list-different .
`,
      confirm: false,
    },

```

...obviously make sure to use right name of config in --config

If there is not xx.ts then see skill xx how to create it and create it.

# .prettierignore

Create also (if it doesn't exist already) file .prettierignore

at least with rules

```

node_modules
/coverage/
/package.json
pnpm-workspace.yaml
pnpm-lock.yaml
yarn.lock
/var/
/build/
preprocessed.js
vite.config.*

```