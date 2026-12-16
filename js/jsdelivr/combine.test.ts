/*
 * Native node.js tests for js/jsdelivr/combine.ts
 *
 * /bin/bash test__node.sh js/jsdelivr/combine.test.ts
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import combine from "./combine.ts";

const relativeFilename = "js/jsdelivr/combine.test.ts";

const jquery = { user: "jquery", repository: "jquery", path: "dist/jquery.min.js", ref: "3.1" };
const bootstrap = { user: "twbs", repository: "bootstrap", path: "dist/js/bootstrap.min.js", ref: "3.3" };
const classnames = { path: "node_modules/classnames/bind.js", version: "2.3.2" };
const confirm = { path: "node_modules/@inquirer/confirm/dist/index.js", version: "6.0.12" };

describe(`describe_test: ${relativeFilename} combine`, () => {
  it("1 file, github", () => {
    assert.strictEqual(combine([jquery]), "https://cdn.jsdelivr.net/gh/jquery/jquery@3.1/dist/jquery.min.js");
  });

  it("1 file, npm", () => {
    assert.strictEqual(combine([confirm]), "https://cdn.jsdelivr.net/npm/@inquirer/confirm@6.0.12/dist/index.js");
  });

  it("2 files, github", () => {
    assert.strictEqual(
      combine([jquery, bootstrap]),
      "https://cdn.jsdelivr.net/combine/gh/jquery/jquery@3.1/dist/jquery.min.js,gh/twbs/bootstrap@3.3/dist/js/bootstrap.min.js"
    );
  });

  it("2 files, npm", () => {
    assert.strictEqual(
      combine([
        { path: "node_modules/bootstrap/dist/css/bootstrap.min.css", version: "3.3" },
        { path: "node_modules/bootstrap/dist/css/bootstrap-theme.min.css", version: "3.3" },
      ]),
      "https://cdn.jsdelivr.net/combine/npm/bootstrap@3.3/dist/css/bootstrap.min.css,npm/bootstrap@3.3/dist/css/bootstrap-theme.min.css"
    );
  });

  it("2 files, mixed, order preserved", () => {
    assert.strictEqual(
      combine([jquery, classnames]),
      "https://cdn.jsdelivr.net/combine/gh/jquery/jquery@3.1/dist/jquery.min.js,npm/classnames@2.3.2/bind.js"
    );
    assert.strictEqual(
      combine([classnames, jquery]),
      "https://cdn.jsdelivr.net/combine/npm/classnames@2.3.2/bind.js,gh/jquery/jquery@3.1/dist/jquery.min.js"
    );
  });

  it("3 files, mixed", () => {
    assert.strictEqual(
      combine([jquery, confirm, bootstrap]),
      "https://cdn.jsdelivr.net/combine/gh/jquery/jquery@3.1/dist/jquery.min.js,npm/@inquirer/confirm@6.0.12/dist/index.js,gh/twbs/bootstrap@3.3/dist/js/bootstrap.min.js"
    );
  });

  it("github url, alone and mixed with other formats", () => {
    const url = "https://github.com/stopsopa/queryParams/blob/main/e2e/lib.ts";

    assert.strictEqual(combine([url]), "https://cdn.jsdelivr.net/gh/stopsopa/queryParams@main/e2e/lib.ts");
    assert.strictEqual(
      combine([url, classnames, jquery]),
      "https://cdn.jsdelivr.net/combine/gh/stopsopa/queryParams@main/e2e/lib.ts,npm/classnames@2.3.2/bind.js,gh/jquery/jquery@3.1/dist/jquery.min.js"
    );
  });

  it("comma in filename doesn't split the list", () => {
    assert.strictEqual(
      combine([{ path: "node_modules/classnames/a,b.js", version: "2.3.2" }, classnames]),
      "https://cdn.jsdelivr.net/combine/npm/classnames@2.3.2/a%2Cb.js,npm/classnames@2.3.2/bind.js"
    );
  });

  it("invalid args throw", () => {
    assert.throws(() => combine(["https://example.com/a.js"]), /githubUrl error/);
    assert.throws(() => combine([]), /files must be non empty array/);
    // @ts-expect-error neither of two formats
    assert.throws(() => combine([jquery, { path: "a.js" }]), /files\[1\] must be/);
    assert.throws(() => combine([{ ...jquery, version: "3.1" }]), /files\[0\] must be/);
    assert.throws(() => combine([{ ...jquery, ref: "" }]), /ref must be non empty/);
    assert.throws(() => combine([{ ...classnames, version: "" }]), /version must be non empty/);
  });
});
