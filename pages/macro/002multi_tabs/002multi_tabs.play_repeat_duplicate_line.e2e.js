// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Playing the same macro many times in a row: macro duplicates the current line and moves to the next one,
 * executed 7 times from the first line of the sample text (sampleText.js) it duplicates all 7 lines.
 * Checked: text of the editor after 7 plays. Copy in the macro is dynamic (every play copies its own line),
 * empty line has nothing to copy and still gets its copy (only the new line is typed),
 * trailing space of the last line stays only in its copy (ACE trims the line where new line is typed),
 * cursor after every play is where the next play has to start.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.play_repeat_duplicate_line.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.play_repeat_duplicate_line.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.play_repeat_duplicate_line.e2e.js
 */

import text from "./sampleText.js";

const macro = [["gotolinestart"], ["selectlineend"], ["copy"], ["gotolineend"], "\n", ["paste"], ["golinedown"]];

const times = 7;

test.describe("adeeditor makro", () => {
  test("play: macro duplicating the line executed 7 times", async ({ page }) => {
    await page.goto(`/pages/macro/002multi_tabs/index.html?clicksecure`);

    await page.waitForFunction(() => window.tool && window.editors && window.editors.one);

    await page.evaluate(
      ({ data, macro }) => {
        const editor = window.editors.one.editor;

        editor.setValue(data);

        editor.selection.moveTo(0, 0);

        window.tool.injectList(macro);
      },
      { data: text, macro }
    );

    await page.keyboard.press("Meta+J"); // to focus on first ace editor

    const getValue = () => page.evaluate(() => window.editors.one.editor.getValue());

    const row = () => page.evaluate(() => window.editors.one.editor.getCursorPosition().row);

    for (let i = 0; i < times; i += 1) {
      await page.getByTestId("macro-play").click();

      // two lines further: below the copy which was just made
      expect(await row()).toEqual((i + 1) * 2);
    }

    const value = await getValue();

    // every line of the sample text twice, except of the empty one after the last new line character.
    // NOTICE: the first "zzz" line has no space at the end: ACE removes trailing white spaces of the line
    // when new line is typed at its end, the copy (pasted) still has it
    expect(value.split("\n")).toEqual([
      "aaa abc ujm ddd ujm yhn hhh ol end ghj aaa",
      "aaa abc ujm ddd ujm yhn hhh ol end ghj aaa",
      "bbb abc ujm ddd ujm yhn ol end ghj bbb",
      "bbb abc ujm ddd ujm yhn ol end ghj bbb",
      "ccc ujm ddd ujm yhn ol end ghj ccc",
      "ccc ujm ddd ujm yhn ol end ghj ccc",
      "ddd abc ujm ujm ol yhn end ghj ddd",
      "ddd abc ujm ujm ol yhn end ghj ddd",
      "eee ujm ol  ujm yhn ghj eee",
      "eee ujm ol  ujm yhn ghj eee",
      "",
      "",
      "zzz abc ujm ddd  ujm yhn ol end ghj",
      "zzz abc ujm ddd  ujm yhn ol end ghj ",
      "",
    ]);
  });
});
