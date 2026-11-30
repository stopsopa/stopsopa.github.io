/**
 * Tests of toBitwarden.ts - native node.js test runner, no dependencies.
 *
 * Run from the root of the project:
 *   node --test bash/auth/toBitwarden.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import toBitwarden from "./toBitwarden.ts";

const URL_MAIN =
  "https://stopsopa.github.io.com:4339/auth.html?project=https://github.com/stopsopa/stopsopa.github.io&script=scripts/secureenv.sh";

const REGEX_MAIN =
  ".*[?&]project=https://github\\.com/stopsopa/stopsopa\\.github\\.io&script=scripts/secureenv\\.sh(&.*)?$";

describe("toBitwarden - generated regex", () => {
  it("main example: host with port", () => {
    assert.equal(toBitwarden(URL_MAIN), REGEX_MAIN);
  });

  it("schema, host and port don't matter", () => {
    assert.equal(
      toBitwarden(
        "https://stopsopa.github.io/auth.html?project=https://github.com/stopsopa/stopsopa.github.io&script=scripts/secureenv.sh"
      ),
      REGEX_MAIN
    );

    assert.equal(
      toBitwarden(
        "http://localhost/auth.html?project=https://github.com/stopsopa/stopsopa.github.io&script=scripts/secureenv.sh"
      ),
      REGEX_MAIN
    );
  });

  it("single parameter", () => {
    assert.equal(toBitwarden("https://stopsopa.github.io/auth.html?a=b"), ".*[?&]a=b(&.*)?$");
  });

  it("hash is ignored", () => {
    assert.equal(toBitwarden("https://stopsopa.github.io/auth.html?a=b#some_hash"), ".*[?&]a=b(&.*)?$");
  });

  it("hash of auth.sh (#port.state.fields) is ignored", () => {
    assert.equal(
      toBitwarden("https://stopsopa.github.io/auth.html?a=b#55532.935667d501c275af5d083f4a69b2e038.username,password"),
      ".*[?&]a=b(&.*)?$"
    );
  });

  it("question mark in the hash is not the beginning of the query", () => {
    assert.equal(toBitwarden("https://stopsopa.github.io/auth.html?a=b#hash?c=d"), ".*[?&]a=b(&.*)?$");
  });

  it("only query string given", () => {
    assert.equal(toBitwarden("?a=b&c=d"), ".*[?&]a=b&c=d(&.*)?$");
  });

  it("whitespaces around are trimmed", () => {
    assert.equal(toBitwarden("  https://stopsopa.github.io/auth.html?a=b \n"), ".*[?&]a=b(&.*)?$");
  });

  it("& from the beginning and the end of the query is removed", () => {
    assert.equal(toBitwarden("https://stopsopa.github.io/auth.html?&a=b&c=d&&"), ".*[?&]a=b&c=d(&.*)?$");
  });

  it("characters special for regex are escaped", () => {
    assert.equal(
      toBitwarden("https://stopsopa.github.io/auth.html?a=.*+?^${}()|[]\\"),
      ".*[?&]a=\\.\\*\\+\\?\\^\\$\\{\\}\\(\\)\\|\\[\\]\\\\(&.*)?$"
    );
  });

  it("second question mark belongs to the query and is escaped", () => {
    assert.equal(toBitwarden("https://stopsopa.github.io/auth.html?a=b?c"), ".*[?&]a=b\\?c(&.*)?$");
  });

  it("encoded characters are left as they are", () => {
    assert.equal(toBitwarden("https://stopsopa.github.io/auth.html?a=b%20c%2Fd"), ".*[?&]a=b%20c%2Fd(&.*)?$");
  });
});

describe("toBitwarden - errors", () => {
  it("no query string", () => {
    assert.throws(() => toBitwarden("https://stopsopa.github.io/auth.html"), /there is no query string/);
  });

  it("no query string, but question mark in the hash", () => {
    assert.throws(() => toBitwarden("https://stopsopa.github.io/auth.html#hash?a=b"), /there is no query string/);
  });

  it("empty string", () => {
    assert.throws(() => toBitwarden(""), /there is no query string/);
  });

  it("empty query string", () => {
    assert.throws(() => toBitwarden("https://stopsopa.github.io/auth.html?"), /query string is empty/);

    assert.throws(() => toBitwarden("https://stopsopa.github.io/auth.html?#hash"), /query string is empty/);

    assert.throws(() => toBitwarden("https://stopsopa.github.io/auth.html?&&"), /query string is empty/);
  });

  it("not a string", () => {
    // @ts-expect-error - wrong type on purpose
    assert.throws(() => toBitwarden(undefined), /url should be a string/);
  });
});

/**
 * The generated string used as real regex, case insensitive - as Bitwarden does.
 */
describe("toBitwarden - generated regex matches urls", () => {
  const regex = new RegExp(toBitwarden(URL_MAIN), "i");

  it("the url it was generated from", () => {
    assert.equal(regex.test(URL_MAIN), true);
  });

  it("the same query on different schema, host and port", () => {
    assert.equal(
      regex.test(
        "http://localhost:8080/auth.html?project=https://github.com/stopsopa/stopsopa.github.io&script=scripts/secureenv.sh"
      ),
      true
    );
  });

  it("more parameters after", () => {
    assert.equal(regex.test(`${URL_MAIN}&extra=1`), true);
  });

  it("more parameters before", () => {
    assert.equal(
      regex.test(
        "https://stopsopa.github.io/auth.html?extra=1&project=https://github.com/stopsopa/stopsopa.github.io&script=scripts/secureenv.sh"
      ),
      true
    );
  });

  it("not: different value of the last parameter", () => {
    assert.equal(regex.test(`${URL_MAIN}x`), false);

    assert.equal(
      regex.test(
        "https://stopsopa.github.io/auth.html?project=https://github.com/stopsopa/stopsopa.github.io&script=other.sh"
      ),
      false
    );
  });

  it("not: different name of the first parameter", () => {
    assert.equal(
      regex.test(
        "https://stopsopa.github.io/auth.html?xproject=https://github.com/stopsopa/stopsopa.github.io&script=scripts/secureenv.sh"
      ),
      false
    );
  });

  it("not: escaped dot doesn't match any character", () => {
    assert.equal(
      regex.test(
        "https://stopsopa.github.io/auth.html?project=https://githubXcom/stopsopa/stopsopa.github.io&script=scripts/secureenv.sh"
      ),
      false
    );
  });

  it("not: no query at all", () => {
    assert.equal(regex.test("https://stopsopa.github.io/auth.html"), false);
  });
});
