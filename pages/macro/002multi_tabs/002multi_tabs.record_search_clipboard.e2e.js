// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Two kinds of search steps in the macro: "search for this phrase" and "search for whatever is in the clipboard".
 * Checked:
 *   - phrase searched in the search box of ACE which was copied earlier in the same recording is recorded
 *     as ["search_clipboard", {...}] (no phrase in the step), and following jumps to the next match
 *     as ["findnext", { clipboard: true, ... }]
 *   - play of such macro from the same place gives the same text as recording
 *   - play from another place, where different word is copied by the macro, searches for THAT word (dynamic)
 *   - phrase which was not copied in the recording is still recorded with the phrase itself
 *     (["_delegation_typefind", { needle, ... }]), also when something else was copied before
 *   - copied word with the space before it (selectwordright from the end of a word) and searched without the space:
 *     recorded with "trim: true" and played dynamically too
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.record_search_clipboard.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.record_search_clipboard.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.record_search_clipboard.e2e.js
 */

import text from "./sampleText.js";

test.describe("adeeditor makro", () => {
  test("record: search for the phrase from the clipboard is dynamic, other phrases are fixed", async ({ page }) => {
    await page.goto(`/pages/macro/002multi_tabs/index.html?clicksecure`);

    const setInitial = async (column) => {
      await page.evaluate(
        ({ data, column }) => {
          return new Promise((resolve) => {
            (function execute() {
              try {
                const editor = window.editors.one.editor;

                editor.setValue(data);

                editor.selection.moveTo(0, column);

                resolve(true);
              } catch (e) {
                setTimeout(() => execute(), 100);
              }
            })();
          });
        },
        { data: text, column }
      );
    };

    const getValue = () => page.evaluate(() => window.editors.one.editor.getValue());

    const recorded = () => page.evaluate(() => window.tool.list().list);

    // cmd+f / cmd+g / cmd+c are taken by the browser in playwright, so commands are called directly
    const command = (name) => page.evaluate((name) => window.editors.one.editor.execCommand(name), name);

    const searchField = page.locator(".ace_search_field").first();

    // opens the search box and puts the phrase in the search field (like typing or pasting it there)
    const search = async (needle, { enter }) => {
      await command("find");

      await searchField.waitFor();

      await expect(searchField).toBeFocused();

      await page.keyboard.press("Meta+A");

      await page.keyboard.type(needle, { delay: 50 });

      await page.waitForTimeout(100); // search box runs the search 20ms after input

      if (enter) {
        await page.keyboard.press("Enter"); // jump to next match
      }

      await page.keyboard.press("Escape"); // close search box, focus back to the editor

      await page.waitForFunction(() => window.editors.one.editor.isFocused());
    };

    // gotowordright stops at the end of a word and at the beginning of the next one:
    // from the beginning of the line 4 jumps end at the beginning of the third word, then that word is selected
    const selectThirdWord = async () => {
      for (let i = 0; i < 4; i += 1) {
        await command("gotowordright");
      }

      await command("selectwordright");
    };

    const mark = async () => {
      await page.keyboard.press("ArrowRight");

      await page.keyboard.type("!");
    };

    const startRecording = async (column) => {
      await setInitial(column);

      await page.keyboard.press("Meta+J"); // to focus on first ace editor

      await page.getByTestId("macro-record").click();

      await page.locator('[data-record="1"]').first().waitFor();

      await page.keyboard.press("Meta+J");

      // editor.focus() of ACE (behind Meta+J) focuses its input once more from a timer (setTimeout 0).
      // The search box opened before that timer fires loses the focus back to the editor,
      // so let the timer go first: this one is queued after it
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 20)));
    };

    // NOTICE: recording is not switched off by hand before play: button play does it itself

    const options = { wrap: true, caseSensitive: false, wholeWord: false, regExp: false };

    // ---------- 1. searched phrase is what was copied in this recording: dynamic
    await startRecording(0);

    await selectThirdWord(); // "ujm"

    await command("copy");

    await search("ujm", { enter: true });

    await mark();

    await command("findnext");

    await mark();

    const dynamic = [
      ["gotowordright"],
      ["gotowordright"],
      ["gotowordright"],
      ["gotowordright"],
      ["selectwordright"],
      ["copy"],
      ["search_clipboard", options],
      ["findnext", { clipboard: true, ...options }],
      ["gotoright"],
      "!",
      ["findnext", { clipboard: true, ...options }],
      ["gotoright"],
      "!",
    ];

    expect(await recorded()).toEqual(dynamic);

    const afterRecording = await getValue();

    const lines = text.split("\n");

    expect(afterRecording).toEqual(
      [
        "aaa abc ujm ddd ujm! yhn hhh ol end ghj aaa",
        "bbb abc ujm! ddd ujm yhn ol end ghj bbb",
        ...lines.slice(2),
      ].join("\n")
    );

    // play from the same place: the same result as after recording
    await setInitial(0);

    await page.getByTestId("macro-play").click();

    expect(await getValue()).toEqual(afterRecording);

    // play from another place: the macro copies "ddd" there, so "ddd" is searched, not "ujm"
    await setInitial(4);

    await page.getByTestId("macro-play").click();

    expect(await getValue()).toEqual(
      [
        lines[0],
        "bbb abc ujm ddd! ujm yhn ol end ghj bbb",
        "ccc ujm ddd! ujm yhn ol end ghj ccc",
        ...lines.slice(3),
      ].join("\n")
    );

    // ---------- 2. searched phrase was not copied in this recording: fixed phrase in the step
    await startRecording(0);

    await selectThirdWord(); // "ujm"

    await command("copy");

    await search("yhn", { enter: true });

    await mark();

    const yhn = { needle: "yhn", ...options };

    expect(await recorded()).toEqual([
      ["gotowordright"],
      ["gotowordright"],
      ["gotowordright"],
      ["gotowordright"],
      ["selectwordright"],
      ["copy"],
      ["_delegation_typefind", yhn],
      ["findnext", yhn],
      ["gotoright"],
      "!",
    ]);

    // fixed phrase: "yhn" is searched no matter what the macro copies
    await setInitial(4);

    await page.getByTestId("macro-play").click();

    // (typed phrase stops at the first "yhn", Enter jumps to the one in the second line)
    expect((await getValue()).split("\n").slice(0, 2)).toEqual([lines[0], "bbb abc ujm ddd ujm yhn! ol end ghj bbb"]);

    // ---------- 3. word copied with the space before it, searched without the space: dynamic with trim
    await startRecording(0);

    await command("gotowordright");

    await command("gotowordright");

    await command("gotowordright");

    await command("selectwordright"); // " "

    await command("selectwordright"); // " ujm"

    await command("copy");

    await search("ujm", { enter: true });

    await mark();

    expect(await recorded()).toEqual([
      ["gotowordright"],
      ["gotowordright"],
      ["gotowordright"],
      ["selectwordright"],
      ["selectwordright"],
      ["copy"],
      ["search_clipboard", { trim: true, ...options }],
      ["findnext", { clipboard: true, trim: true, ...options }],
      ["gotoright"],
      "!",
    ]);

    const afterTrimRecording = await getValue();

    await setInitial(0);

    await page.getByTestId("macro-play").click();

    expect(await getValue()).toEqual(afterTrimRecording);

    // from another place " ddd" is copied, "ddd" is searched
    await setInitial(4);

    await page.getByTestId("macro-play").click();

    expect((await getValue()).split("\n").slice(0, 2)).toEqual([lines[0], "bbb abc ujm ddd! ujm yhn ol end ghj bbb"]);
  });
});
