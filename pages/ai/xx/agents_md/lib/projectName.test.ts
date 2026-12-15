/**
 * Tests of projectName.ts, native node.js test runner. From the root of the project:
 *
 *   /bin/bash test__node.sh pages/ai/xx/agents_md/lib/projectName.test.ts
 */
import { describe, it } from "node:test";

import assert from "node:assert/strict";

import { normaliseGitUrl, denormaliseGitUrl, isProjectName } from "./projectName.ts";

const NAME = "github.com:stopsopa__select-component.git";

const SSH = "git@github.com:stopsopa/select-component.git";

const HTTPS = "https://github.com/stopsopa/select-component.git";

describe("normaliseGitUrl", () => {
  it("ssh", () => {
    assert.equal(normaliseGitUrl(SSH), NAME);
  });

  it("https", () => {
    assert.equal(normaliseGitUrl(HTTPS), NAME);
  });

  it("http", () => {
    assert.equal(normaliseGitUrl("http://github.com/stopsopa/select-component.git"), NAME);
  });

  it("whitespaces around", () => {
    assert.equal(normaliseGitUrl(`  ${SSH}\n`), NAME);
  });

  it(".git missing, / at the end", () => {
    assert.equal(normaliseGitUrl("https://github.com/stopsopa/select-component"), NAME);
    assert.equal(normaliseGitUrl("https://github.com/stopsopa/select-component/"), NAME);
    assert.equal(normaliseGitUrl("git@github.com:stopsopa/select-component"), NAME);
  });

  it("more segments (gitlab groups)", () => {
    assert.equal(normaliseGitUrl("git@gitlab.com:group/sub/repo.git"), "gitlab.com:group__sub__repo.git");
    assert.equal(normaliseGitUrl("https://gitlab.com/group/sub/repo.git"), "gitlab.com:group__sub__repo.git");
  });

  it("not a git url", () => {
    for (const url of ["", "abc", NAME, "ftp://github.com/a/b.git", "git@github.com", "https://github.com/"]) {
      assert.throws(() => normaliseGitUrl(url), /is not a git url/, url);
    }
  });

  it("not allowed segments", () => {
    assert.throws(() => normaliseGitUrl("git@github.com:a/../b.git"), /not allowed segment/);
    assert.throws(() => normaliseGitUrl("git@github.com:a//b.git"), /not allowed segment/);
    assert.throws(() => normaliseGitUrl("git@github.com:a/b c.git"), /not allowed segment/);
    assert.throws(() => normaliseGitUrl("git@github.com:a/b~c.git"), /not allowed segment/);
  });

  it("underscores which would be ambiguous -> ~", () => {
    assert.equal(normaliseGitUrl("git@github.com:stopsopa/__claude.git"), "github.com:stopsopa__~~claude.git");
    assert.equal(normaliseGitUrl("git@github.com:a/b__c.git"), "github.com:a__b~~c.git");
    assert.equal(normaliseGitUrl("git@github.com:a_/b.git"), "github.com:a~__b.git");
    assert.equal(normaliseGitUrl("git@github.com:a/_b.git"), "github.com:a__~b.git");
    assert.equal(normaliseGitUrl("git@github.com:a/b_.git"), "github.com:a__b_.git");
    assert.equal(normaliseGitUrl("git@github.com:a/b_c_d.git"), "github.com:a__b_c_d.git");
  });
});

describe("denormaliseGitUrl", () => {
  it("ssh is the default", () => {
    assert.equal(denormaliseGitUrl(NAME), SSH);
    assert.equal(denormaliseGitUrl(NAME, "ssh"), SSH);
  });

  it("https", () => {
    assert.equal(denormaliseGitUrl(NAME, "https"), HTTPS);
  });

  it("more segments", () => {
    assert.equal(denormaliseGitUrl("gitlab.com:group__sub__repo.git"), "git@gitlab.com:group/sub/repo.git");
    assert.equal(
      denormaliseGitUrl("gitlab.com:group__sub__repo.git", "https"),
      "https://gitlab.com/group/sub/repo.git"
    );
  });

  it("not a name", () => {
    for (const name of ["", SSH, HTTPS, "github.com:a/b.git", "github.com:a__b", "../x.git"]) {
      assert.throws(() => denormaliseGitUrl(name), /is not a name of a project/, name);
    }
  });
});

describe("both ways", () => {
  it("url -> name -> url", () => {
    assert.equal(denormaliseGitUrl(normaliseGitUrl(SSH), "ssh"), SSH);
    assert.equal(denormaliseGitUrl(normaliseGitUrl(HTTPS), "https"), HTTPS);
    assert.equal(denormaliseGitUrl(normaliseGitUrl(SSH), "https"), HTTPS);
    assert.equal(denormaliseGitUrl(normaliseGitUrl(HTTPS), "ssh"), SSH);
  });

  it("underscores", () => {
    for (const url of [
      "git@github.com:stopsopa/__claude.git",
      "git@github.com:_a_/b___c.git",
      "git@github.com:a_b/c_.git",
      "git@gitlab.com:x__/__y/z.git",
    ]) {
      const name = normaliseGitUrl(url);

      assert.equal(isProjectName(name), true, name);
      assert.equal(denormaliseGitUrl(name), url);
    }
  });

  it("name -> url -> name", () => {
    assert.equal(normaliseGitUrl(denormaliseGitUrl(NAME, "ssh")), NAME);
    assert.equal(normaliseGitUrl(denormaliseGitUrl(NAME, "https")), NAME);
  });
});

describe("isProjectName", () => {
  it("valid", () => {
    assert.equal(isProjectName(NAME), true);
  });

  it("invalid", () => {
    for (const name of ["", ".", "..", "../a:b.git", "github.com:a/b.git", "github.com:a__b", SSH, null, 5]) {
      assert.equal(isProjectName(name), false, String(name));
    }
  });
});
