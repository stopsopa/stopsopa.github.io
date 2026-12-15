/*
 * Native node.js tests for js/jsdelivr/jsdelivr.ts
 *
 * /bin/bash test__node.sh js/jsdelivr/jsdelivr.test.ts
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import jsdelivr from "./jsdelivr.ts";

const relativeFilename = "js/jsdelivr/jsdelivr.test.ts";

const path = "popover/skills/popover/popover.js";

describe(`describe_test: ${relativeFilename} jsdelivr`, () => {
  it("tag", () => {
    assert.strictEqual(
      jsdelivr("stopsopa", "popover", path, "v1.0.0"),
      "https://cdn.jsdelivr.net/gh/stopsopa/popover@v1.0.0/popover/skills/popover/popover.js",
    );
  });

  it("commit", () => {
    assert.strictEqual(
      jsdelivr("stopsopa", "popover", path, "9df50841210473f252569b0d65ef94e34fa5f85f"),
      "https://cdn.jsdelivr.net/gh/stopsopa/popover@9df50841210473f252569b0d65ef94e34fa5f85f/popover/skills/popover/popover.js",
    );
  });

  it("branch", () => {
    assert.strictEqual(
      jsdelivr("stopsopa", "popover", path, "main"),
      "https://cdn.jsdelivr.net/gh/stopsopa/popover@main/popover/skills/popover/popover.js",
    );
  });

  it("leading ./ and / stripped", () => {
    const expected = "https://cdn.jsdelivr.net/gh/stopsopa/popover@main/popover/skills/popover/popover.js";
    assert.strictEqual(jsdelivr("stopsopa", "popover", `./${path}`, "main"), expected);
    assert.strictEqual(jsdelivr("stopsopa", "popover", `/${path}`, "main"), expected);
  });

  it("segments encoded", () => {
    assert.strictEqual(
      jsdelivr("stopsopa", "popover", "dir with space/a#b.js", "main"),
      "https://cdn.jsdelivr.net/gh/stopsopa/popover@main/dir%20with%20space/a%23b.js",
    );
  });

  it("empty args throw", () => {
    assert.throws(() => jsdelivr("", "popover", path, "main"), /user must be non empty/);
    assert.throws(() => jsdelivr("stopsopa", "", path, "main"), /repository must be non empty/);
    assert.throws(() => jsdelivr("stopsopa", "popover", "", "main"), /path must be non empty/);
    assert.throws(() => jsdelivr("stopsopa", "popover", path, " "), /ref must be non empty/);
    assert.throws(() => jsdelivr("stopsopa", "popover", "./", "main"), /path must point to a file/);
  });
});
