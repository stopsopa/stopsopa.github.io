// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * /bin/bash playwright.sh
 * PWDEBUG=1 /bin/bash playwright.sh
 * /bin/bash playwright.sh --target docker
 */
/**
 * Text to play with macros - use it in new tests
 * (join instead of template literal: there is a trailing space in "zzz" line which editors like to strip)
 */
const text = [
  "aaa abc ujm ddd ujm yhn hhh ol end ghj aaa",
  "bbb abc ujm ddd ujm yhn ol end ghj bbb",
  "ccc ujm ddd ujm yhn ol end ghj ccc",
  "ddd abc ujm ujm ol yhn end ghj ddd",
  "eee ujm ol  ujm yhn ghj eee",
  "",
  "zzz abc ujm ddd  ujm yhn ol end ghj ",
  "",
].join("\n");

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

  /**
   * Panel in the bottom right corner (RecordedSteps.jsx) shows steps live while recording,
   * shown/hidden with the button next to "play"
   */
  test("record: panel with recorded steps", async ({ page }) => {
    await page.goto(`/pages/macro/002multi_tabs/index.html?clicksecure`);

    await page.evaluate(
      ({ data }) => {
        return new Promise((resolve) => {
          (function execute() {
            try {
              const editor = window.editors.one.editor;

              editor.setValue(data);

              editor.selection.moveTo(0, 0);

              resolve(true);
            } catch (e) {
              setTimeout(() => execute(), 100);
            }
          })();
        });
      },
      { data: text }
    );

    const box = page.getByTestId("macro-steps-box");

    const steps = page.getByTestId("macro-steps");

    const toggle = page.getByTestId("macro-steps-toggle");

    await expect(box).toHaveCount(0); // hidden by default

    await toggle.click();

    await expect(box).toBeVisible();

    await expect(steps).toHaveValue("[]");

    await page.keyboard.press("Meta+J"); // to focus on first ace editor

    await page.getByTestId("macro-record").click();

    await page.locator('[data-record="1"]').first().waitFor();

    await page.keyboard.press("Meta+J");

    await expect(box).toBeVisible(); // switching record on doesn't hide it

    await expect(box).toHaveCSS("position", "fixed");

    await page.evaluate(() => {
      const editor = window.editors.one.editor;

      editor.execCommand("gotowordright");
      editor.execCommand("insertstring", "-");
      editor.execCommand("insertstring", "+");
    });

    await expect(steps).toHaveValue(`[
  ["gotowordright"],
  "-+"
]`);

    await expect(page.getByTestId("macro-steps-count")).toHaveText("2");

    await page.evaluate(() => {
      const editor = window.editors.one.editor;

      editor.execCommand("selectwordright");
      editor.execCommand("copy");
    });

    await expect(steps).toHaveValue(`[
  ["gotowordright"],
  "-+",
  ["selectwordright"],
  ["copy"]
]`);

    // steps stay visible after recording is switched off
    await page.getByTestId("macro-record").click();

    await page.locator('[data-record="0"]').first().waitFor();

    await expect(box).toBeVisible();

    await expect(page.getByTestId("macro-steps-count")).toHaveText("4");

    await toggle.click();

    await expect(box).toHaveCount(0);

    // steps are not lost when panel is hidden
    await toggle.click();

    await expect(page.getByTestId("macro-steps-count")).toHaveText("4");
  });

  /**
   * Panel is anchored to the bottom right corner, so it is resized with the handle in its top left corner
   */
  test("panel with recorded steps: resize by dragging top left corner", async ({ page }) => {
    await page.goto(`/pages/macro/002multi_tabs/index.html?clicksecure`);

    await page.getByTestId("macro-steps-toggle").click();

    const box = page.getByTestId("macro-steps-box");

    await expect(box).toBeVisible();

    const before = await box.boundingBox();

    const handle = await page.getByTestId("macro-steps-resize").boundingBox();

    const x = handle.x + handle.width / 2;

    const y = handle.y + handle.height / 2;

    await page.mouse.move(x, y);

    await page.mouse.down();

    await page.mouse.move(x - 100, y - 60, { steps: 5 });

    await page.mouse.up();

    const after = await box.boundingBox();

    expect(Math.round(after.width - before.width)).toEqual(100);

    expect(Math.round(after.height - before.height)).toEqual(60);

    // bottom right corner didn't move
    expect(Math.round(after.x + after.width)).toEqual(Math.round(before.x + before.width));

    expect(Math.round(after.y + after.height)).toEqual(Math.round(before.y + before.height));

    // moving the mouse after release doesn't resize anymore
    await page.mouse.move(x - 200, y - 200);

    const later = await box.boundingBox();

    expect(later).toEqual(after);

    // textarea follows the size of the panel
    const textarea = await page.getByTestId("macro-steps").boundingBox();

    expect(textarea.height).toBeGreaterThan(before.height);
  });
});
