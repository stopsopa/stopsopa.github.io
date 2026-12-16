/*
 * Native node.js tests for pages/services/jsdelivr/entries.ts
 *
 * /bin/bash test__node.sh pages/services/jsdelivr/entries.test.ts
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import {
  buildLink,
  changeUrl,
  createEntry,
  decodeEntries,
  encodeEntries,
  isComplete,
  parseUrl,
  switchGithubType,
  type Entry,
} from "./entries.ts";

const relativeFilename = "pages/services/jsdelivr/entries.test.ts";

const github: Entry = {
  type: "g",
  values: { user: "jquery", repository: "jquery", ref: "3.1", path: "dist/jquery.min.js" },
};
const npm: Entry = { type: "n", values: { version: "2.3.2", path: "node_modules/classnames/bind.js" } };

describe(`describe_test: ${relativeFilename} entries`, () => {
  it("encode", () => {
    assert.strictEqual(
      encodeEntries([github, npm]),
      "g,jquery,jquery,3.1,dist/jquery.min.js,n,2.3.2,node_modules/classnames/bind.js"
    );
  });

  it("encode -> decode", () => {
    const special: Entry = { type: "n", values: { version: "~2 || ^3", path: "node_modules/a/100%,b c.js" } };

    for (const list of [[], [github], [createEntry("g")], [createEntry("n"), github, special, createEntry("n")]]) {
      assert.deepStrictEqual(decodeEntries(encodeEntries(list)), list);
    }
  });

  it("decode damaged value", () => {
    assert.throws(() => decodeEntries("x,a,b"), /unknown type of entry/);
    assert.throws(() => decodeEntries("n,%,b"), URIError);
    assert.deepStrictEqual(decodeEntries("n,1"), [{ type: "n", values: { version: "1", path: "" } }]);
  });

  it("isComplete", () => {
    assert.strictEqual(isComplete(github), true);
    assert.strictEqual(isComplete(createEntry("g")), false);
    assert.strictEqual(isComplete({ ...npm, values: { ...npm.values, version: " " } }), false);
  });

  it("buildLink", () => {
    assert.strictEqual(
      buildLink([{ ...npm, values: { ...npm.values, version: " 2.3.2 " } }]),
      "https://cdn.jsdelivr.net/npm/classnames@2.3.2/bind.js"
    );
    assert.strictEqual(
      buildLink([github, npm]),
      "https://cdn.jsdelivr.net/combine/gh/jquery/jquery@3.1/dist/jquery.min.js,npm/classnames@2.3.2/bind.js"
    );
    assert.throws(
      () => buildLink([{ type: "n", values: { version: "1", path: "a.js" } }]),
      /path must point to a file/
    );
  });

  const url = "https://github.com/stopsopa/queryParams/blob/main/e2e/lib.ts";

  it("github url: ref from url, can be changed", () => {
    const entry = changeUrl(url);

    assert.deepStrictEqual(entry, { type: "u", values: { url, ref: "main" } });
    assert.deepStrictEqual(decodeEntries(encodeEntries([entry, npm])), [entry, npm]);
    assert.strictEqual(buildLink([entry]), "https://cdn.jsdelivr.net/gh/stopsopa/queryParams@main/e2e/lib.ts");
    assert.strictEqual(
      buildLink([{ ...entry, values: { ...entry.values, ref: "v1.0.0" } }]),
      "https://cdn.jsdelivr.net/gh/stopsopa/queryParams@v1.0.0/e2e/lib.ts"
    );
  });

  it("github url: empty and incorrect", () => {
    assert.deepStrictEqual(parseUrl(" "), { file: null, error: null });
    assert.match(parseUrl("https://example.com").error ?? "", /githubUrl error/);
    assert.strictEqual(isComplete(changeUrl("https://example.com")), false);
  });

  it("switchGithubType carries data over", () => {
    const manual: Entry = {
      type: "g",
      values: { user: "stopsopa", repository: "queryParams", ref: "feature/abc", path: "dir a/b#c.js" },
    };

    assert.deepStrictEqual(switchGithubType(switchGithubType(manual, "u"), "g"), manual);
    assert.strictEqual(buildLink([switchGithubType(manual, "u")]), buildLink([manual]));
    assert.deepStrictEqual(switchGithubType({ type: "u", values: { url, ref: "v2" } }, "g").values, {
      user: "stopsopa",
      repository: "queryParams",
      ref: "v2",
      path: "e2e/lib.ts",
    });
    assert.deepStrictEqual(switchGithubType(createEntry("g"), "u"), createEntry("u"));
    assert.deepStrictEqual(switchGithubType(createEntry("u"), "g"), createEntry("g"));
  });
});
