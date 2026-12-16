/*
 * Native node.js tests for js/jsdelivr/npm.ts
 *
 * /bin/bash test__node.sh js/jsdelivr/npm.test.ts
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import npm from "./npm.ts";

const relativeFilename = "js/jsdelivr/npm.test.ts";

describe(`describe_test: ${relativeFilename} npm`, () => {
  it("scoped package, nested file", () => {
    assert.strictEqual(
      npm("node_modules/@inquirer/confirm/dist/index.js", "6.0.12"),
      "npm/@inquirer/confirm@6.0.12/dist/index.js"
    );
  });

  it("package, file in root", () => {
    assert.strictEqual(npm("node_modules/classnames/bind.js", "2.3.2"), "npm/classnames@2.3.2/bind.js");
    assert.strictEqual(npm("node_modules/dotenv/config.js", "16.4.7"), "npm/dotenv@16.4.7/config.js");
  });

  it("scoped package, dots in filename", () => {
    assert.strictEqual(
      npm("node_modules/@dnd-kit/modifiers/dist/modifiers.esm.js", "6.0.1"),
      "npm/@dnd-kit/modifiers@6.0.1/dist/modifiers.esm.js"
    );
  });

  it("everything up to last node_modules ignored", () => {
    const expected = "npm/classnames@2.3.2/bind.js";
    assert.strictEqual(npm("./node_modules/classnames/bind.js", "2.3.2"), expected);
    assert.strictEqual(npm("/abs/project/node_modules/classnames/bind.js", "2.3.2"), expected);
    assert.strictEqual(npm("node_modules/other/node_modules/classnames/bind.js", "2.3.2"), expected);
    assert.strictEqual(npm("node_modules/.pnpm/classnames@2.3.2/node_modules/classnames/bind.js", "2.3.2"), expected);
  });

  it("segments encoded", () => {
    assert.strictEqual(
      npm("node_modules/classnames/dir with space/a#b.js", "2.3.2"),
      "npm/classnames@2.3.2/dir%20with%20space/a%23b.js"
    );
  });

  it("invalid args throw", () => {
    assert.throws(() => npm("", "2.3.2"), /path must be non empty/);
    assert.throws(() => npm("node_modules/classnames/bind.js", " "), /version must be non empty/);
    assert.throws(() => npm("classnames/bind.js", "2.3.2"), /path must point to a file/);
    assert.throws(() => npm("node_modules/classnames", "2.3.2"), /path must point to a file/);
    assert.throws(() => npm("node_modules/classnames/", "2.3.2"), /path must point to a file/);
    assert.throws(() => npm("node_modules/@inquirer/confirm", "6.0.12"), /path must point to a file/);
  });
});
