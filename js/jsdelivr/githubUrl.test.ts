/*
 * Native node.js tests for js/jsdelivr/githubUrl.ts
 *
 * /bin/bash test__node.sh js/jsdelivr/githubUrl.test.ts
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import githubUrl from "./githubUrl.ts";

const relativeFilename = "js/jsdelivr/githubUrl.test.ts";

const base = "https://github.com/stopsopa/queryParams";
const expected = { user: "stopsopa", repository: "queryParams", ref: "main", path: "e2e/lib.ts" };

describe(`describe_test: ${relativeFilename} githubUrl`, () => {
  it("branch", () => {
    assert.deepStrictEqual(githubUrl(`${base}/blob/main/e2e/lib.ts`), expected);
  });

  it("tag, commit, file in root", () => {
    assert.deepStrictEqual(githubUrl(`${base}/blob/v1.0.0/e2e/lib.ts`), { ...expected, ref: "v1.0.0" });
    assert.deepStrictEqual(githubUrl(`${base}/blob/9df50841210473f252569b0d65ef94e34fa5f85f/README.md`), {
      ...expected,
      ref: "9df50841210473f252569b0d65ef94e34fa5f85f",
      path: "README.md",
    });
  });

  it("long form of ref", () => {
    assert.deepStrictEqual(githubUrl(`${base}/blob/refs/heads/main/e2e/lib.ts`), expected);
    assert.deepStrictEqual(githubUrl(`${base}/raw/refs/tags/v1/e2e/lib.ts`), { ...expected, ref: "v1" });
  });

  it("query string and hash ignored", () => {
    assert.deepStrictEqual(githubUrl(`${base}/blob/main/e2e/lib.ts?plain=1#L10-L20`), expected);
  });

  it("encoded characters decoded", () => {
    assert.deepStrictEqual(githubUrl(`${base}/blob/feature%2Fabc/dir%20a/b%23c.js`), {
      ...expected,
      ref: "feature/abc",
      path: "dir a/b#c.js",
    });
  });

  it("incorrect urls throw", () => {
    for (const url of [
      "",
      "stopsopa/queryParams",
      base,
      `${base}/blob/main`,
      `${base}/blob/main/`,
      `${base}/tree/main/e2e`,
      `${base}/blob/main/%.js`,
      "https://gitlab.com/stopsopa/queryParams/blob/main/e2e/lib.ts",
      "ftp://github.com/stopsopa/queryParams/blob/main/e2e/lib.ts",
    ]) {
      assert.throws(() => githubUrl(url), /githubUrl error: expected https/, url);
    }
  });
});
