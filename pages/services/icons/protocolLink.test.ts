/**
 * Tests of ./protocolLink.ts: link of the protocol "web+icons" -> query string of the page.
 *
 * /bin/bash test__node.sh pages/services/icons/protocolLink.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { searchOfLink } from "./protocolLink.ts";

// what Chrome does with %s of "protocol_handlers"
const launched = (link: string) => `?pwa&link=${encodeURIComponent(link)}`;

describe("describe_test: pages/services/icons/protocolLink.test.ts", () => {
  it("no link", () => {
    assert.strictEqual(searchOfLink("?pwa&q=trash"), null);
    assert.strictEqual(searchOfLink(""), null);
  });

  it("phrases and filters", () => {
    assert.strictEqual(
      searchOfLink(launched("web+icons://search?q=trash,delete&n=outline")),
      "?pwa=&q=trash,delete&n=outline",
    );
  });

  it("phrase with a space", () => {
    assert.strictEqual(searchOfLink(launched("web+icons://search?q=arrow%20left,back")), "?pwa=&q=arrow+left,back");
  });

  it("tab", () => {
    assert.strictEqual(searchOfLink(launched("web+icons://open?t=library&f=trash")), "?pwa=&t=library&f=trash");
  });

  it("link without a query only opens the app", () => {
    assert.strictEqual(searchOfLink(launched("web+icons://open")), "?pwa=");
  });

  it("hash of the link is ignored", () => {
    assert.strictEqual(searchOfLink(launched("web+icons://search?q=bin#x")), "?pwa=&q=bin");
  });

  it("value of the link wins over the one of the page", () => {
    assert.strictEqual(searchOfLink(`?q=old&link=${encodeURIComponent("web+icons://search?q=new")}`), "?q=new");
  });

  it("not a link of this app: only removed", () => {
    assert.strictEqual(searchOfLink(launched("https://github.com/?q=trash")), "?pwa=");
    assert.strictEqual(searchOfLink("?link=abc"), "");
  });

  it("a link can't carry another link", () => {
    assert.strictEqual(searchOfLink(launched("web+icons://search?q=bin&link=web%2Bicons%3A%2F%2Fx")), "?pwa=&q=bin");
  });
});
