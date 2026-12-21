// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * /bin/bash playwright.sh
 * PWDEBUG=1 /bin/bash playwright.sh
 * /bin/bash playwright.sh --target docker
 */
test.describe("adeeditor makro", () => {
  test("blueprint", async ({ page, browserName }) => {
    await page.goto(`/pages/macro/002multi_tabs/index.html?clicksecure`);

    const data = `
aaa abc ujm ddd ujm yhn ol end
bbb abc ujm ddd ujm yhn ol end
ccc ujm ddd ujm yhn ol end
ddd abc ujm ujm ol yhn end
eee ujm ol  ujm yhn

zzz abc ujm ddd  ujm yhn ol end

`;

    const makro = [
      [
        "_delegation_typefind",
        {
          needle: "ujm",
          wrap: true,
          caseSensitive: false,
          wholeWord: false,
          regExp: false,
        },
      ],
      ["gotowordleft"],
      "-",
      ["gotowordright"],
      "-",
      ["findnext"],
      ["gotowordleft"],
      "-",
      ["gotowordright"],
      "-",
      [
        "_delegation_typefind",
        {
          needle: "yhn",
          wrap: true,
          caseSensitive: false,
          wholeWord: false,
          regExp: false,
        },
      ],
      ["gotowordleft"],
      "-",
      ["gotowordright"],
      "-",
      ["gotolinestart"],
      ["selectwordright"],
      ["copy"],
      ["gotowordright"],
      ["paste"],
      " ",
      ["golinedown"],
      ["gotolinestart"],
    ];

    await page.evaluate(
      ({ data, makro }) => {
        return new Promise((resolve) => {
          (function execute() {
            try {
              window.editors.one.editor.setValue(data);

              window.editors.one.editor.selection.moveTo(0, 0);

              tool.injectList(makro);

              resolve(true);
            } catch (e) {
              setTimeout(() => execute(), 100);
            }
          })();
        });
      },
      { data, makro }
    );

    await page.keyboard.press("Meta+J"); // to focus on first ace editor

    await page.keyboard.press("Meta+R"); // run macro 6 times

    await page.keyboard.press("Meta+R");

    await page.keyboard.press("Meta+R");

    await page.keyboard.press("Meta+R");

    await page.keyboard.press("Meta+R");

    await page.keyboard.press("Meta+R");

    const contentAfterApplyingMacro = await page.evaluate(
      () => {
        return window.editors.one.editor.getValue();
      },
      { data, makro }
    );

    expect(contentAfterApplyingMacro).toEqual(`
aaa aaa abc -ujm- ddd -ujm- -yhn- ol end
bbb bbb abc -ujm- ddd -ujm- -yhn- ol end
ccc ccc -ujm- ddd -ujm- -yhn- ol end
ddd ddd abc -ujm- -ujm- ol -yhn- end
eee eee -ujm- ol  -ujm- -yhn-

zzz zzz abc -ujm- ddd  -ujm- -yhn- ol end

`);
  });

  /**
   * Real recording (button "record"), not injected list.
   * Commands are executed through editor.execCommand() instead of real key presses, because shortcuts
   * (cmd+g vs ctrl+k) and access to system clipboard differ between OSes and browsers.
   * For the recorder it is the same path: it listens to "afterExec" of ACE commands.
   *
   * Covered:
   *   - findnext (cmd+g) of the phrase searched BEFORE recording was switched on
   *   - select + copy + paste somewhere else (dynamic: on play pastes what was copied on play)
   *   - paste of text which was not copied during recording (fixed text)
   */
  test("record: findnext with last search, copy & paste", async ({ page }) => {
    await page.goto(`/pages/macro/002multi_tabs/index.html?clicksecure`);

    const data = `aaa ujm end
bbb ujm end
ccc ujm end
`;

    const search = {
      needle: "ujm",
      wrap: true,
      caseSensitive: false,
      wholeWord: false,
      regExp: false,
    };

    await page.evaluate(
      ({ data, search }) => {
        return new Promise((resolve) => {
          (function execute() {
            try {
              const editor = window.editors.one.editor;

              editor.setValue(data);

              // search done before recording
              const { needle, ...rest } = search;

              editor.find(needle, rest);

              editor.selection.moveTo(0, 0);

              resolve(true);
            } catch (e) {
              setTimeout(() => execute(), 100);
            }
          })();
        });
      },
      { data, search }
    );

    await page.keyboard.press("Meta+J"); // to focus on first ace editor

    await page.getByTestId("macro-record").click();

    await page.locator('[data-record="1"]').first().waitFor();

    // click on the button took focus from the editor, and not focused editor is overwritten with the value
    // from react state (cursor jumps to the beginning) - user would click back to the editor too
    await page.keyboard.press("Meta+J");

    await page.evaluate(() => {
      const editor = window.editors.one.editor;

      editor.execCommand("findnext");
      editor.execCommand("gotowordleft");
      editor.execCommand("insertstring", "-");
      editor.execCommand("gotowordright");
      editor.execCommand("insertstring", "-");

      editor.execCommand("gotolinestart");
      editor.execCommand("selectwordright");
      editor.execCommand("copy");
      editor.execCommand("gotolineend");
      editor.execCommand("paste", { text: "aaa" }); // what browser would send after copy above

      editor.execCommand("insertstring", " ");
      editor.execCommand("paste", { text: "EXT" }); // not copied during recording

      editor.execCommand("golinedown");
      editor.execCommand("gotolinestart");
    });

    const recorded = await page.evaluate(() => window.tool.list().list);

    expect(recorded).toEqual([
      ["findnext", search],
      ["gotowordleft"],
      "-",
      ["gotowordright"],
      "-",
      ["gotolinestart"],
      ["selectwordright"],
      ["copy"],
      ["gotolineend"],
      ["paste"],
      " ",
      ["paste", { text: "EXT" }],
      ["golinedown"],
      ["gotolinestart"],
    ]);

    await page.getByTestId("macro-play").click();

    await page.getByTestId("macro-play").click();

    const contentAfterApplyingMacro = await page.evaluate(() => {
      return window.editors.one.editor.getValue();
    });

    expect(contentAfterApplyingMacro).toEqual(`aaa -ujm- endaaa EXT
bbb -ujm- endbbb EXT
ccc -ujm- endccc EXT
`);
  });
});
