// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Playing a macro with a search by regular expression ("regExp": true) followed by a series of find next,
 * each followed by moving the cursor and typing.
 * Checked: text of the editor after play. Every jump lands on the next match of the regular expression
 * (not on the text selected by the previous match), text typed by earlier steps doesn't disturb the following jumps.
 *
 * NOTICE about the starting text: the expected text has every line twice, and the macro does 10 insertions
 * while the sample text (sampleText.js) has only 6 matches of [a-z]{2}c. So the macro was recorded on the sample text
 * with every line duplicated, cursor in the second line: that is what the test starts from.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.play_regexp_findnext.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.play_regexp_findnext.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.play_regexp_findnext.e2e.js
 */

import text from "./sampleText.js";

// every line of the sample text twice
const initial = text
  .split("\n")
  .flatMap((line) => [line, line])
  .join("\n");

const search = { needle: "[a-z]{2}c", wrap: true, caseSensitive: false, wholeWord: false, regExp: true };

const macro = [
  ["_delegation_typefind", search],
  ["findnext", search],
  ["gotoright"],
  ["gotoright"],
  "tes ",
  ["findnext", search],
  ["gotoright"],
  " test",
  ["findnext", search],
  ["gotoright"],
  ["gotoright"],
  "test ",
  ["findnext", search],
  ["gotoright"],
  " test",
  ["findnext", search],
  ["gotoright"],
  ["gotoright"],
  "test ",
  ["findnext", search],
  ["gotoright"],
  " test",
  ["findnext", search],
  ["gotoright"],
  ["gotoright"],
  "test ",
  ["gotoright"],
  ["findnext", search],
  ["gotoright"],
  " test ",
  ["findnext", search],
  ["gotoright"],
  " test",
  ["findnext", search],
  ["gotoright"],
  " test2",
];

const expected = [
  "aaa abc ujm ddd ujm yhn hhh ol end ghj aaa",
  "aaa abc ujm ddd ujm yhn hhh ol end ghj aaa",
  "bbb abc tes ujm ddd ujm yhn ol end ghj bbb",
  "bbb abc test ujm ddd ujm yhn ol end ghj bbb",
  "ccc test ujm ddd ujm yhn ol end ghj ccc test",
  "ccc test ujm ddd ujm yhn ol end ghj ccc test",
  "ddd abc test ujm ujm ol yhn end ghj ddd",
  "ddd abc test  ujm ujm ol yhn end ghj ddd",
  "eee ujm ol  ujm yhn ghj eee",
  "eee ujm ol  ujm yhn ghj eee",
  "",
  "",
  "zzz abc test ujm ddd  ujm yhn ol end ghj ",
  "zzz abc test2 ujm ddd  ujm yhn ol end ghj ",
  "",
  "",
].join("\n");

test.describe("adeeditor makro", () => {
  test("play: search by regular expression and series of find next with typing", async ({ page }) => {
    await page.goto(`/pages/macro/002multi_tabs/index.html?clicksecure`);

    await page.waitForFunction(() => window.tool && window.editors && window.editors.one);

    await page.evaluate(
      ({ data, macro }) => {
        const editor = window.editors.one.editor;

        editor.setValue(data);

        // second line: the search lands on "abc" of that line, the first find next on "abc" of the first "bbb" line
        editor.selection.moveTo(1, 0);

        window.tool.injectList(macro);
      },
      { data: initial, macro }
    );

    await page.keyboard.press("Meta+J"); // to focus on first ace editor

    await page.getByTestId("macro-play").click();

    const value = await page.evaluate(() => window.editors.one.editor.getValue());

    expect(value).toEqual(expected);
  });
});
