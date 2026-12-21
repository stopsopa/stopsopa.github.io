// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Playing a macro given as ready list of steps (tool.injectList(), no recording), 6 times in a row with cmd+r.
 * One run of the macro edits one line: wraps two "ujm" and one "yhn" with dashes (typed search + find next),
 * duplicates the first word of the line (select, copy, paste) and moves to the next line.
 * Checked: text of the editor after all 6 runs.
 * The oldest test of the macro feature - the base other tests were modeled on.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.blueprint.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.blueprint.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.blueprint.e2e.js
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
});
