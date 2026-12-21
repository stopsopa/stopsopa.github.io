// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Playing a macro with one typed search followed by many "find next" jumps, some of them one after another
 * without any other step in between: text is added after 1st, 3rd and 10th match of "ujm".
 * Macro and expected text come from a real recording.
 * Checked: text of the editor after one play.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.play_series_findnext.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.play_series_findnext.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.play_series_findnext.e2e.js
 */

import text from "./sampleText.js";

test.describe("adeeditor makro", () => {
  /**
   * Macro with a typed search followed by many "find next" jumps (some of them one after another),
   * text added after 1st, 3rd and 10th match of "ujm"
   */
  test("play: typed search and series of find next", async ({ page }) => {
    await page.goto(`/pages/macro/002multi_tabs/index.html?clicksecure`);

    const ujm = { needle: "ujm", wrap: true, caseSensitive: false, wholeWord: false, regExp: false };

    const makro = [
      ["_delegation_typefind", ujm],
      ["gotoright"],
      ["gotoright"],
      "added ",
      ["findnext", ujm],
      ["findnext", ujm],
      ["gotoright"],
      " added",
      ["findnext", ujm],
      ["findnext", ujm],
      ["findnext", ujm],
      ["findnext", ujm],
      ["findnext", ujm],
      ["findnext", ujm],
      ["findnext", ujm],
      ["gotoright"],
      " added",
    ];

    await page.evaluate(
      ({ data, makro }) => {
        return new Promise((resolve) => {
          (function execute() {
            try {
              const editor = window.editors.one.editor;

              editor.setValue(data);

              editor.selection.moveTo(0, 0);

              tool.injectList(makro);

              resolve(true);
            } catch (e) {
              setTimeout(() => execute(), 100);
            }
          })();
        });
      },
      { data: text, makro }
    );

    await page.keyboard.press("Meta+J"); // to focus on first ace editor

    await page.getByTestId("macro-play").click();

    const contentAfterApplyingMacro = await page.evaluate(() => window.editors.one.editor.getValue());

    expect(contentAfterApplyingMacro).toEqual(
      [
        "aaa abc ujm added ddd ujm yhn hhh ol end ghj aaa",
        "bbb abc ujm added ddd ujm yhn ol end ghj bbb",
        "ccc ujm ddd ujm yhn ol end ghj ccc",
        "ddd abc ujm ujm ol yhn end ghj ddd",
        "eee ujm ol  ujm added yhn ghj eee",
        "",
        "zzz abc ujm ddd  ujm yhn ol end ghj ",
        "",
      ].join("\n")
    );
  });
});
