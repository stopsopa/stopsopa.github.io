/**
 * Tests of ./urlBarAddress.ts: where an address typed into the address bar of the installed app "Icons" leads.
 *
 * /bin/bash test__node.sh pages/services/icons/urlBarAddress.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { pageOf, pageOfAddress } from "./urlBarAddress.ts";

const where = {
  href: "https://example.com/pages/services/icons/index.html?q=trash#old",
  scope: "/pages/services/icons/",
};

describe("describe_test: pages/services/icons/urlBarAddress.test.ts", () => {
  it("pageOf", () => {
    assert.strictEqual(pageOf(new URL(where.href)), "/pages/services/icons/index.html?q=trash#old");
  });

  it("full address of the app", () => {
    assert.strictEqual(
      pageOfAddress("  https://example.com/pages/services/icons/index.html?q=bin,delete  ", where),
      "/pages/services/icons/index.html?q=bin,delete",
    );
  });

  it("path from the root", () => {
    assert.strictEqual(pageOfAddress("/pages/services/icons/?pwa", where), "/pages/services/icons/?pwa");
  });

  it("query alone replaces query and hash of the current page", () => {
    assert.strictEqual(pageOfAddress("?q=copy", where), "/pages/services/icons/index.html?q=copy");
  });

  it("hash alone keeps the query", () => {
    assert.strictEqual(pageOfAddress("#new", where), "/pages/services/icons/index.html?q=trash#new");
  });

  it("round trip: the address the bar shows leads to the same page", () => {
    assert.strictEqual(pageOfAddress(where.href, where), pageOf(new URL(where.href)));
  });

  it("refused: empty", () => {
    assert.throws(() => pageOfAddress("   ", where), /The address is empty/);
  });

  it("refused: plain text", () => {
    assert.throws(() => pageOfAddress("trash", where), /Not an address of this app/);
  });

  it("refused: other protocol", () => {
    assert.throws(() => pageOfAddress("javascript:alert(1)", where), /Not an address of this app/);
  });

  it("refused: protocol relative address", () => {
    assert.throws(() => pageOfAddress("//github.com/pages/services/icons/", where), /Not an address of this app/);
  });

  it("refused: another origin", () => {
    assert.throws(() => pageOfAddress("https://github.com/stopsopa", where), /is not this app/);
  });

  it("refused: outside of the scope", () => {
    assert.throws(() => pageOfAddress("/pages/bash/index.html", where), /is outside of this app/);
  });
});
