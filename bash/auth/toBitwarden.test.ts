/**
 * Tests of toBitwarden.ts - native node.js test runner, no dependencies.
 *
 * Run from the root of the project:
 *   node --test bash/auth/toBitwarden.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import toBitwarden, { shrinkProject, toRegex } from "./toBitwarden.ts";

const PROJECT = "https://github.com/stopsopa/stopsopa.github.io";

const SCRIPT = "scripts/secureenv.sh";

const QUERY_MAIN = "?p=github.com/stopsopa/stopsopa.github.io&s=scripts/secureenv.sh";

const REGEX_MAIN = ".*[?&]p=github\\.com/stopsopa/stopsopa\\.github\\.io&s=scripts/secureenv\\.sh([&#].*)?$";

const URL_MAIN = `https://stopsopa.github.io/auth.html${QUERY_MAIN}`;

describe("toBitwarden - query and regex from project and script", () => {
  it("main example", () => {
    assert.deepEqual(toBitwarden(PROJECT, SCRIPT), { query: QUERY_MAIN, regex: REGEX_MAIN });
  });

  it("project already shrunk gives the same", () => {
    assert.deepEqual(toBitwarden("github.com/stopsopa/stopsopa.github.io", SCRIPT), {
      query: QUERY_MAIN,
      regex: REGEX_MAIN,
    });
  });

  it("script is taken as it is, only trimmed", () => {
    assert.equal(
      toBitwarden(PROJECT, "  ./Dir/My_Script.sh \n").query,
      "?p=github.com/stopsopa/stopsopa.github.io&s=./Dir/My_Script.sh"
    );
  });

  it("regex is built from the query", () => {
    const { query, regex } = toBitwarden("github.com/a/b", "c.sh");

    assert.equal(regex, toRegex(query));
  });
});

describe("toBitwarden - errors", () => {
  it("empty project", () => {
    assert.throws(() => toBitwarden("", SCRIPT), /project is empty/);

    assert.throws(() => toBitwarden("  https://  ", SCRIPT), /project is empty/);
  });

  it("empty script", () => {
    assert.throws(() => toBitwarden(PROJECT, ""), /script is empty/);

    assert.throws(() => toBitwarden(PROJECT, "   "), /script is empty/);
  });

  it("forbidden characters in project", () => {
    assert.throws(() => toBitwarden("github.com/a/b?c=d", SCRIPT), /project .* can't contain/);

    assert.throws(() => toBitwarden("github.com/a/b#c", SCRIPT), /project .* can't contain/);

    assert.throws(() => toBitwarden("github.com/a b", SCRIPT), /project .* can't contain/);
  });

  it("forbidden characters in script", () => {
    assert.throws(() => toBitwarden(PROJECT, "a&b.sh"), /script .* can't contain/);

    assert.throws(() => toBitwarden(PROJECT, "my script.sh"), /script .* can't contain/);
  });

  it("not a string", () => {
    // @ts-expect-error - wrong type on purpose
    assert.throws(() => toBitwarden(undefined, SCRIPT), /project should be a string/);

    // @ts-expect-error - wrong type on purpose
    assert.throws(() => toBitwarden(PROJECT, undefined), /script should be a string/);
  });
});

describe("shrinkProject", () => {
  it("schema is removed", () => {
    assert.equal(
      shrinkProject("https://github.com/stopsopa/stopsopa.github.io"),
      "github.com/stopsopa/stopsopa.github.io"
    );

    assert.equal(shrinkProject("http://github.com/stopsopa/xx"), "github.com/stopsopa/xx");

    assert.equal(shrinkProject("ssh://git@github.com/stopsopa/xx"), "git@github.com/stopsopa/xx");
  });

  it("no schema - no change", () => {
    assert.equal(shrinkProject("github.com/stopsopa/xx"), "github.com/stopsopa/xx");
  });

  it("slashes and .git from the end are removed", () => {
    assert.equal(shrinkProject("https://github.com/stopsopa/xx/"), "github.com/stopsopa/xx");

    assert.equal(shrinkProject("https://github.com/stopsopa/xx.git"), "github.com/stopsopa/xx");

    assert.equal(shrinkProject("https://github.com/stopsopa/xx.git//"), "github.com/stopsopa/xx");
  });

  it("whitespaces around are trimmed", () => {
    assert.equal(shrinkProject("  https://github.com/stopsopa/xx \n"), "github.com/stopsopa/xx");
  });
});

describe("toRegex - generated regex", () => {
  it("only query string given", () => {
    assert.equal(toRegex("?a=b&c=d"), ".*[?&]a=b&c=d([&#].*)?$");
  });

  it("schema, host and port don't matter", () => {
    assert.equal(toRegex(URL_MAIN), REGEX_MAIN);

    assert.equal(toRegex(`http://localhost:4339/auth.html${QUERY_MAIN}`), REGEX_MAIN);
  });

  it("hash is ignored", () => {
    assert.equal(toRegex("https://stopsopa.github.io/auth.html?a=b#some_hash"), ".*[?&]a=b([&#].*)?$");
  });

  it("hash of auth.sh (#port.state.fields) is ignored", () => {
    assert.equal(
      toRegex("https://stopsopa.github.io/auth.html?a=b#55532.935667d501c275af5d083f4a69b2e038.username,password"),
      ".*[?&]a=b([&#].*)?$"
    );
  });

  it("question mark in the hash is not the beginning of the query", () => {
    assert.equal(toRegex("https://stopsopa.github.io/auth.html?a=b#hash?c=d"), ".*[?&]a=b([&#].*)?$");
  });

  it("whitespaces around are trimmed", () => {
    assert.equal(toRegex("  https://stopsopa.github.io/auth.html?a=b \n"), ".*[?&]a=b([&#].*)?$");
  });

  it("& from the beginning and the end of the query is removed", () => {
    assert.equal(toRegex("https://stopsopa.github.io/auth.html?&a=b&c=d&&"), ".*[?&]a=b&c=d([&#].*)?$");
  });

  it("characters special for regex are escaped", () => {
    assert.equal(
      toRegex("https://stopsopa.github.io/auth.html?a=.*+?^${}()|[]\\"),
      ".*[?&]a=\\.\\*\\+\\?\\^\\$\\{\\}\\(\\)\\|\\[\\]\\\\([&#].*)?$"
    );
  });

  it("second question mark belongs to the query and is escaped", () => {
    assert.equal(toRegex("https://stopsopa.github.io/auth.html?a=b?c"), ".*[?&]a=b\\?c([&#].*)?$");
  });

  it("encoded characters are left as they are", () => {
    assert.equal(toRegex("https://stopsopa.github.io/auth.html?a=b%20c%2Fd"), ".*[?&]a=b%20c%2Fd([&#].*)?$");
  });
});

describe("toRegex - errors", () => {
  it("no query string", () => {
    assert.throws(() => toRegex("https://stopsopa.github.io/auth.html"), /there is no query string/);
  });

  it("no query string, but question mark in the hash", () => {
    assert.throws(() => toRegex("https://stopsopa.github.io/auth.html#hash?a=b"), /there is no query string/);
  });

  it("empty string", () => {
    assert.throws(() => toRegex(""), /there is no query string/);
  });

  it("empty query string", () => {
    assert.throws(() => toRegex("https://stopsopa.github.io/auth.html?"), /query string is empty/);

    assert.throws(() => toRegex("https://stopsopa.github.io/auth.html?#hash"), /query string is empty/);

    assert.throws(() => toRegex("https://stopsopa.github.io/auth.html?&&"), /query string is empty/);
  });

  it("not a string", () => {
    // @ts-expect-error - wrong type on purpose
    assert.throws(() => toRegex(undefined), /url should be a string/);
  });
});

/**
 * The generated string used as real regex, case insensitive - as Bitwarden does.
 */
describe("toBitwarden - generated regex matches urls", () => {
  const regex = new RegExp(toBitwarden(PROJECT, SCRIPT).regex, "i");

  it("the url auth.sh builds from the query", () => {
    assert.equal(regex.test(URL_MAIN), true);
  });

  it("the same query on different schema, host and port", () => {
    assert.equal(regex.test(`http://localhost:8080/auth.html${QUERY_MAIN}`), true);
  });

  it("with the hash added by auth.sh (#port.state.fields)", () => {
    assert.equal(regex.test(`${URL_MAIN}#55532.935667d501c275af5d083f4a69b2e038.username,password`), true);
  });

  it("more parameters after", () => {
    assert.equal(regex.test(`${URL_MAIN}&extra=1`), true);
  });

  it("more parameters before", () => {
    assert.equal(
      regex.test(
        "https://stopsopa.github.io/auth.html?extra=1&p=github.com/stopsopa/stopsopa.github.io&s=scripts/secureenv.sh"
      ),
      true
    );
  });

  it("not: different value of the last parameter", () => {
    assert.equal(regex.test(`${URL_MAIN}x`), false);

    assert.equal(
      regex.test("https://stopsopa.github.io/auth.html?p=github.com/stopsopa/stopsopa.github.io&s=other.sh"),
      false
    );
  });

  it("not: different name of the first parameter", () => {
    assert.equal(
      regex.test(
        "https://stopsopa.github.io/auth.html?xp=github.com/stopsopa/stopsopa.github.io&s=scripts/secureenv.sh"
      ),
      false
    );
  });

  it("not: escaped dot doesn't match any character", () => {
    assert.equal(
      regex.test(
        "https://stopsopa.github.io/auth.html?p=githubXcom/stopsopa/stopsopa.github.io&s=scripts/secureenv.sh"
      ),
      false
    );
  });

  it("not: no query at all", () => {
    assert.equal(regex.test("https://stopsopa.github.io/auth.html"), false);
  });
});
