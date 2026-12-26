/**
 * Tests of ./protocolLink.ts: link of the protocol "web+icons" -> page of the app.
 *
 * /bin/bash test__node.sh pages/services/icons/protocolLink.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { pageOfLink } from "./protocolLink.ts";

const scope = "/pages/services/icons/";
const pathname = "/pages/services/icons/index.html";

// what Chrome does with %s of "protocol_handlers"
const launched = (link: string) => ({ pathname, search: `?pwa&link=${encodeURIComponent(link)}`, hash: "" });

describe("describe_test: pages/services/icons/protocolLink.test.ts", () => {
  it("no link", () => {
    assert.strictEqual(pageOfLink({ pathname, search: "?pwa&q=trash", hash: "" }, scope), null);
    assert.strictEqual(pageOfLink({ pathname, search: "", hash: "" }, scope), null);
  });

  it("the link is the address of the page: path, query and hash as they are", () => {
    assert.deepStrictEqual(
      pageOfLink(launched("web+icons://pages/services/icons/index.html?q=trash,delete&n=outline#x"), scope),
      { pathname, search: "?q=trash,delete&n=outline", hash: "#x" },
    );
  });

  it("phrase with a space", () => {
    assert.deepStrictEqual(
      pageOfLink(launched("web+icons://pages/services/icons/index.html?q=arrow%20left,back"), scope),
      { pathname, search: "?q=arrow%20left,back", hash: "" },
    );
  });

  it("link without a query", () => {
    assert.deepStrictEqual(pageOfLink(launched("web+icons://pages/services/icons/"), scope), {
      pathname: "/pages/services/icons/",
      search: "",
      hash: "",
    });
  });

  it("outside of the scope: only removed", () => {
    assert.deepStrictEqual(pageOfLink(launched("web+icons://pages/bash/index.html?q=trash"), scope), {
      pathname,
      search: "?pwa=",
      hash: "",
    });
  });

  it("'..' can't leave the scope", () => {
    assert.deepStrictEqual(pageOfLink(launched("web+icons://pages/services/icons/../../bash/index.html"), scope), {
      pathname,
      search: "?pwa=",
      hash: "",
    });
  });

  it("another host can't be smuggled with extra slashes", () => {
    assert.deepStrictEqual(pageOfLink(launched("web+icons:////github.com/pages/services/icons/"), scope), {
      pathname,
      search: "?pwa=",
      hash: "",
    });
  });

  it("not a link of this protocol: only removed", () => {
    assert.deepStrictEqual(pageOfLink(launched("https://github.com/pages/services/icons/"), scope), {
      pathname,
      search: "?pwa=",
      hash: "",
    });
    assert.deepStrictEqual(pageOfLink({ pathname, search: "?link=abc", hash: "#h" }, scope), {
      pathname,
      search: "",
      hash: "#h",
    });
  });
});
