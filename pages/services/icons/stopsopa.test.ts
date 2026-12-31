/**
 * Pure functions of ./stopsopa.ts, no requests are made.
 *
 * /bin/bash test__node.sh pages/services/icons/stopsopa.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { isStopsopa, parseList, searchList } from "./stopsopa.ts";

describe("describe_test: pages/services/icons/stopsopa.test.ts", () => {
  const list = parseList({ "clone.svg": "clone, mirror", "pull.svg": "pull, download", "push.svg": "git push" });

  it("parseList: keys without .svg", () => {
    assert.deepStrictEqual(list, { clone: "clone, mirror", pull: "pull, download", push: "git push" });
  });

  it("searchList: by name and by phrases", () => {
    assert.deepStrictEqual(searchList(list, ["download"]), ["stopsopa:pull"]);
    assert.deepStrictEqual(searchList(list, ["pu"]), ["stopsopa:pull", "stopsopa:push"]);
    assert.deepStrictEqual(searchList(list, ["mirror", "git"]), ["stopsopa:clone", "stopsopa:push"]);
    assert.deepStrictEqual(searchList(list, ["trash"]), []);
  });

  it("isStopsopa", () => {
    assert.strictEqual(isStopsopa("stopsopa:clone"), true);
    assert.strictEqual(isStopsopa("tabler:trash"), false);
  });
});
