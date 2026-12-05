/**
 * Tests of snippet.ts - native node.js test runner, no dependencies.
 *
 * Run from the root of the project:
 *   node --test bash/auth/lib/snippet.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import snippet, { collect, type State } from "./snippet.ts";

const QUERY = "?p=github.com/stopsopa/stopsopa.github.io&s=scripts/secureenv.sh";

const base: State = {
  query: QUERY,
  mode: "map",
  username: true,
  password: true,
  usernameEnv: "USERNAME",
  passwordEnv: "PASSWORD",
  fields: [],
};

describe("collect", () => {
  it("defaults: username and password", () => {
    assert.deepEqual(collect(base), {
      list: [
        { name: "username", env: "USERNAME" },
        { name: "password", env: "PASSWORD" },
      ],
      errors: [],
    });
  });

  it("empty env vars fall back to defaults, extra field to its name in upper case", () => {
    const { list, errors } = collect({
      ...base,
      usernameEnv: " ",
      passwordEnv: "MY_PASS",
      fields: [
        { name: " extra_data ", env: "" },
        { name: "other", env: "TARGET" },
      ],
    });

    assert.deepEqual(list, [
      { name: "username", env: "USERNAME" },
      { name: "password", env: "MY_PASS" },
      { name: "extra_data", env: "EXTRA_DATA" },
      { name: "other", env: "TARGET" },
    ]);

    assert.deepEqual(errors, []);
  });

  it("extra field without a name is skipped", () => {
    assert.equal(collect({ ...base, fields: [{ name: "", env: "X" }] }).list.length, 2);
  });

  it("error: neither username nor password", () => {
    const { errors } = collect({ ...base, username: false, password: false, fields: [{ name: "a", env: "" }] });

    assert.match(errors.join("|"), /select at least one of: username, password/);
  });

  it("error: invalid and reserved names of the fields", () => {
    assert.match(
      collect({ ...base, fields: [{ name: "a-b", env: "X" }] }).errors.join("|"),
      /invalid name of the field >a-b</
    );

    assert.match(
      collect({ ...base, fields: [{ name: "state", env: "X" }] }).errors.join("|"),
      /invalid name of the field >state</
    );
  });

  it("error: duplicated names of the fields", () => {
    assert.match(
      collect({ ...base, fields: [{ name: "password", env: "X" }] }).errors.join("|"),
      /fields have to be unique/
    );
  });

  it("env vars are validated only in mode map", () => {
    const state: State = { ...base, passwordEnv: "1BAD", fields: [{ name: "a", env: "USERNAME" }] };

    const errors = collect(state).errors.join("|");

    assert.match(errors, /invalid name of env var >1BAD</);

    assert.match(errors, /env vars have to be unique/);

    assert.deepEqual(collect({ ...state, mode: "json" }).errors, []);
  });
});

describe("snippet", () => {
  it("mode map", () => {
    const text = snippet({ ...base, usernameEnv: "MY_USER", fields: [{ name: "extra_data", env: "" }] });

    assert.ok(
      text.includes(
        `source "\${_DIR}/auth.sh" "${QUERY}" --html --map username MY_USER password PASSWORD extra_data EXTRA_DATA <<EEE\n`
      )
    );

    assert.ok(text.includes("    <li>MY_USER</li>\n    <li>PASSWORD</li>\n    <li>EXTRA_DATA</li>\n"));

    assert.ok(text.includes("\nEEE\n"));

    assert.ok(text.includes("# from here exported: ${MY_USER} ${PASSWORD} ${EXTRA_DATA}"));

    // block printing the values, labels padded to the longest one
    assert.ok(
      text.includes(
        "cat <<EEE\n\n  MY_USER:    >${MY_USER}<\n  PASSWORD:   >${PASSWORD}<\n  EXTRA_DATA: >${EXTRA_DATA}<\n\nEEE\n"
      )
    );

    assert.ok(text.startsWith("export NODE_OPTIONS=\n"));
  });

  it("mode json: list of the fields, env vars ignored", () => {
    const text = snippet({ ...base, mode: "json", username: false, fields: [{ name: "extra_data", env: "IGNORED" }] });

    assert.ok(text.includes(`source "\${_DIR}/auth.sh" "${QUERY}" --html --json password extra_data <<EEE\n`));

    assert.ok(text.includes('# from here: ${JSON_STDOUT} = {"password":"...","extra_data":"..."}'));

    // one line per field extracting its value from the json
    assert.ok(
      text.includes(
        `PASSWORD="$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).password)' <<< "\${JSON_STDOUT}")"\n` +
          `EXTRA_DATA="$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).extra_data)' <<< "\${JSON_STDOUT}")"\n`
      )
    );

    // block printing the json and each extracted value, labels padded to the longest one
    assert.ok(
      text.includes(
        "cat <<EEE\n\n  JSON_STDOUT: >${JSON_STDOUT}<\n\n  PASSWORD:   >${PASSWORD}<\n  EXTRA_DATA: >${EXTRA_DATA}<\n\nEEE\n"
      )
    );

    assert.ok(!text.includes("IGNORED"));
  });

  it("url of the generator is added as a comment, only when given", () => {
    const url = "https://stopsopa.github.io/auth.html?project=github.com/a/b&fields=abc:ABC";

    assert.ok(snippet({ ...base, url }).includes(`# generated with (open to change it):\n# ${url}\n`));

    assert.ok(!snippet(base).includes("generated with"));
  });

  it("query not defined yet: placeholder", () => {
    assert.ok(snippet({ ...base, query: "" }).includes('"?p=<project>&s=<script>"'));
  });
});
