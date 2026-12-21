// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Recording of jumps to the next match made INSIDE the search box of ACE (Enter).
 * The search box handles Enter on its own, not through commands of the editor, so these jumps used to be missed
 * by the recorder and play of the macro searched one match too early (result different than during recording).
 * Typing in the search box, Enter and Escape are real key presses here.
 * Checked: list of recorded steps, text after recording, and that play from the original text gives the same text.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.record_searchbox_enter.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.record_searchbox_enter.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.record_searchbox_enter.e2e.js
 */

import text from "./sampleText.js";

test.describe("adeeditor makro", () => {
  /**
   * Search box of ACE handles Enter (jump to next match) on its own, not through commands of the editor.
   * Before the fix these jumps were not recorded, so play of the macro searched one match too early.
   * Typing in the search box and Enter are real key presses here.
   */
  test("record: enter in the search box (find next) is recorded", async ({ page }) => {
    await page.goto(`/pages/macro/002multi_tabs/index.html?clicksecure`);

    const setInitial = async () => {
      await page.evaluate(
        ({ data }) => {
          return new Promise((resolve) => {
            (function execute() {
              try {
                const editor = window.editors.one.editor;

                editor.setValue(data);

                editor.selection.moveTo(0, 5);

                resolve(true);
              } catch (e) {
                setTimeout(() => execute(), 100);
              }
            })();
          });
        },
        { data: text }
      );
    };

    const getValue = () => page.evaluate(() => window.editors.one.editor.getValue());

    // cmd+f / cmd+g are taken by the browser in playwright, so commands are called directly
    const command = (name) => page.evaluate((name) => window.editors.one.editor.execCommand(name), name);

    const searchField = page.locator(".ace_search_field").first();

    const search = async (needle) => {
      await command("find");

      await searchField.waitFor();

      await expect(searchField).toBeFocused();

      await page.keyboard.type(needle, { delay: 50 });

      await page.waitForTimeout(100); // search box runs the search 20ms after input

      await page.keyboard.press("Enter"); // jump to next match

      await page.keyboard.press("Escape"); // close search box, focus back to the editor

      await page.waitForFunction(() => window.editors.one.editor.isFocused());
    };

    const addWord = async () => {
      await page.keyboard.press("ArrowRight");

      await page.keyboard.press("ArrowRight");

      await page.keyboard.type("added ");
    };

    await setInitial();

    await page.keyboard.press("Meta+J"); // to focus on first ace editor

    await page.getByTestId("macro-record").click();

    await page.locator('[data-record="1"]').first().waitFor();

    await page.keyboard.press("Meta+J");

    await page.keyboard.press("Home");

    await search("hhh");

    await addWord();

    await search("ujm");

    await addWord();

    await command("findnext");

    await addWord();

    const hhh = { needle: "hhh", wrap: true, caseSensitive: false, wholeWord: false, regExp: false };

    const ujm = { ...hhh, needle: "ujm" };

    const recorded = await page.evaluate(() => window.tool.list().list);

    expect(recorded).toEqual([
      ["gotolinestart"],
      ["_delegation_typefind", hhh],
      ["findnext", hhh],
      ["gotoright"],
      ["gotoright"],
      "added ",
      ["_delegation_typefind", ujm],
      ["findnext", ujm],
      ["gotoright"],
      ["gotoright"],
      "added ",
      ["findnext", ujm],
      ["gotoright"],
      ["gotoright"],
      "added ",
    ]);

    const afterRecording = await getValue();

    expect(afterRecording).toEqual(
      [
        "aaa abc ujm ddd ujm yhn hhh added ol end ghj aaa",
        "bbb abc ujm ddd ujm added yhn ol end ghj bbb",
        "ccc ujm added ddd ujm yhn ol end ghj ccc",
        "ddd abc ujm ujm ol yhn end ghj ddd",
        "eee ujm ol  ujm yhn ghj eee",
        "",
        "zzz abc ujm ddd  ujm yhn ol end ghj ",
        "",
      ].join("\n")
    );

    // back to the original text and play: the same result as after recording
    await setInitial();

    await page.getByTestId("macro-play").click();

    const afterPlay = await getValue();

    expect(afterPlay).toEqual(afterRecording);
  });
});
