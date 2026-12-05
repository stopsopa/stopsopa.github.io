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

**`prettier.config.ts` is the preferred format.** Use it whenever `package.json` has `"type": "module"` and
TypeScript configuration is supported (see section 3). Do NOT pick `prettier.config.mts` in that case.

The other formats below are only fallbacks for when `prettier.config.ts` can't be used.

Inspect:

- `package.json` and its `type` field.
- The project's Node.js version requirements (`engines`, `.nvmrc`, `.node-version`, etc.).
- Whether the project already uses TypeScript.

Choose one of the following formats.

### Option A (PREFERRED): TypeScript + ESM

**File: `prettier.config.ts`**

Use when:

- `package.json` has `"type": "module"`.
- The project supports the Node.js requirements for TypeScript configuration files.

Fallback **`prettier.config.mts`** (the same content): only when `package.json` is NOT `"type": "module"`
(no `type` field or `"type": "commonjs"`) and ES module syntax is still wanted.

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

With `"type": "module"` in `package.json` plain `.ts` is already an ES module, so the `.mts` extension is not needed.
The `.mts` extension explicitly identifies the file as an ES module, regardless of the project's `package.json` type -
that is why it is the fallback for not ESM projects.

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

## 4. Configuration selection priority

Use this decision process (first match wins):

1. TypeScript configuration supported and `package.json` has `"type": "module"`: **`prettier.config.ts`** (preferred)
2. TypeScript configuration supported, `package.json` is not `"type": "module"`:
   - ES module syntax wanted: `prettier.config.mts`
   - CommonJS syntax wanted: `prettier.config.cts`
3. Otherwise (TypeScript configuration not supported), use `prettier.config.mjs`.

Never create `prettier.config.mts` in a `"type": "module"` project - there it must be `prettier.config.ts`.

Avoid `prettier.config.js`.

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
./node_modules/.bin/prettier --config prettier.config.ts --check .
      `,
      confirm: false,
    },
    [`style:fix`]: {
      command: `
set -e

cat <<EEE

./node_modules/.bin/prettier --config prettier.config.ts --write .

EEE
./node_modules/.bin/prettier --config prettier.config.ts --write .
`,
      confirm: false,
    },
    [`style:list`]: {
      command: `
set -e
./node_modules/.bin/prettier --config prettier.config.ts --list-different .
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
