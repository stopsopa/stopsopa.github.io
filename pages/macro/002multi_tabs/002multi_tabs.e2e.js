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

  /**
   * Window in the top right corner (StepPlayer.jsx), opened with the right button of the group [ play | step by step ].
   * Step which is about to be executed is always highlighted, button "next" executes it and highlights following one.
   */
  test("step by step: next step is always shown, next executes it", async ({ page }) => {
    await page.goto(`/pages/macro/002multi_tabs/index.html?clicksecure`);

    const makro = [["gotowordright"], "-", ["gotolineend"], "+"];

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

    const firstLine = () => page.evaluate(() => window.editors.one.editor.session.getLine(0));

    const cursor = () => page.evaluate(() => window.editors.one.editor.getCursorPosition());

    const box = page.getByTestId("macro-stepper-box");

    const next = page.getByTestId("macro-stepper-next");

    const rows = page.getByTestId("macro-stepper-step");

    const current = page.getByTestId("macro-stepper-current");

    const counter = page.getByTestId("macro-stepper-counter");

    const states = () => rows.evaluateAll((list) => list.map((row) => row.getAttribute("data-state")));

    await expect(box).toHaveCount(0); // closed by default

    await page.getByTestId("macro-stepper-toggle").click();

    await expect(box).toBeVisible();

    await expect(box).toHaveCSS("position", "fixed");

    // top right corner of the viewport
    const viewport = page.viewportSize();

    const position = await box.boundingBox();

    expect(Math.round(position.y)).toEqual(10);

    expect(Math.round(viewport.width - (position.x + position.width))).toEqual(10);

    await expect(rows).toHaveCount(4);

    await expect(counter).toHaveText("step 1 of 4");

    // step which is about to be executed is always shown
    expect(await states()).toEqual(["next", "waiting", "waiting", "waiting"]);

    await expect(current).toHaveText('["gotowordright"]');

    expect(await cursor()).toEqual({ row: 0, column: 0 });

    // press: executes it and shows the following one
    await next.click();

    expect(await states()).toEqual(["done", "next", "waiting", "waiting"]);

    await expect(current).toHaveText('"-"');

    await expect(counter).toHaveText("step 2 of 4");

    expect(await cursor()).toEqual({ row: 0, column: 3 });

    expect(await firstLine()).toEqual("aaa abc ujm ddd ujm yhn hhh ol end ghj aaa");

    await next.click();

    expect(await states()).toEqual(["done", "done", "next", "waiting"]);

    await expect(current).toHaveText('["gotolineend"]');

    expect(await firstLine()).toEqual("aaa- abc ujm ddd ujm yhn hhh ol end ghj aaa");

    await next.click();

    expect(await states()).toEqual(["done", "done", "done", "next"]);

    expect(await firstLine()).toEqual("aaa- abc ujm ddd ujm yhn hhh ol end ghj aaa");

    await next.click();

    expect(await firstLine()).toEqual("aaa- abc ujm ddd ujm yhn hhh ol end ghj aaa+");

    // after the last step it starts from the beginning
    expect(await states()).toEqual(["next", "waiting", "waiting", "waiting"]);

    await expect(counter).toHaveText("step 1 of 4");

    // restart: back to the first step
    await next.click();

    expect(await states()).toEqual(["done", "next", "waiting", "waiting"]);

    await page.getByTestId("macro-stepper-restart").click();

    expect(await states()).toEqual(["next", "waiting", "waiting", "waiting"]);

    // "play" (left button of the group) still executes the whole macro
    await page.evaluate(() => window.editors.one.editor.selection.moveTo(1, 0));

    await page.getByTestId("macro-play").click();

    const secondLine = await page.evaluate(() => window.editors.one.editor.session.getLine(1));

    expect(secondLine).toEqual("bbb- abc ujm ddd ujm yhn ol end ghj bbb+");
  });

  /**
   * Window is pinned to the top right corner, so it is resized with the handle in its bottom left corner
   */
  test("step by step: resize by dragging bottom left corner", async ({ page }) => {
    await page.goto(`/pages/macro/002multi_tabs/index.html?clicksecure`);

    await page.getByTestId("macro-stepper-toggle").click();

    const box = page.getByTestId("macro-stepper-box");

    await expect(box).toBeVisible();

    await expect(page.getByTestId("macro-stepper-counter")).toHaveText("nothing recorded");

    await expect(page.getByTestId("macro-stepper-next")).toBeDisabled();

    const before = await box.boundingBox();

    const handle = await page.getByTestId("macro-stepper-resize").boundingBox();

    const x = handle.x + handle.width / 2;

    const y = handle.y + handle.height / 2;

    await page.mouse.move(x, y);

    await page.mouse.down();

    await page.mouse.move(x - 80, y + 50, { steps: 5 });

    await page.mouse.up();

    const after = await box.boundingBox();

    expect(Math.round(after.width - before.width)).toEqual(80);

    expect(Math.round(after.height - before.height)).toEqual(50);

    // top right corner didn't move
    expect(Math.round(after.x + after.width)).toEqual(Math.round(before.x + before.width));

    expect(Math.round(after.y)).toEqual(Math.round(before.y));

    // closing with the same button
    await page.getByTestId("macro-stepper-toggle").click();

    await expect(box).toHaveCount(0);
  });

  /**
   * record, [ play | step by step ], show steps: next to each other, not one under another
   */
  for (const url of ["/pages/macro/002multi_tabs/index.html?clicksecure", "/pages/macro/003next/index.html?clicksecure"]) {
    test(`buttons of the macro in one row: ${url}`, async ({ page }) => {
      await page.goto(url);

      const boxes = [];

      for (const testid of ["macro-record", "macro-play", "macro-stepper-toggle", "macro-steps-toggle"]) {
        const button = page.getByTestId(testid);

        await expect(button).toBeVisible();

        boxes.push(await button.boundingBox());
      }

      for (let i = 1; i < boxes.length; i += 1) {
        const prev = boxes[i - 1];

        const box = boxes[i];

        // the same row and the same height
        expect(Math.abs(box.y - prev.y)).toBeLessThan(2);

        expect(Math.abs(box.height - prev.height)).toBeLessThan(2);

        // to the right of the previous one, not overlapping
        expect(box.x).toBeGreaterThanOrEqual(Math.floor(prev.x + prev.width) - 1);
      }

      // play and "step by step" are one group: stuck together
      expect(Math.abs(boxes[2].x - (boxes[1].x + boxes[1].width))).toBeLessThan(2);

      // small gcp-css buttons
      expect(boxes[0].height).toBeLessThan(34);
    });
  }

  /**
   * Textarea of the panel with recorded steps is editable: steps pasted as json are loaded as the current macro
   */
  test("panel with recorded steps: paste steps as json and load", async ({ page }) => {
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

    await page.keyboard.press("Meta+J"); // to focus on first ace editor

    await page.getByTestId("macro-steps-toggle").click();

    const steps = page.getByTestId("macro-steps");

    const load = page.getByTestId("macro-steps-load");

    const cancel = page.getByTestId("macro-steps-cancel");

    const error = page.getByTestId("macro-steps-error");

    const count = page.getByTestId("macro-steps-count");

    const list = () => page.evaluate(() => window.tool.list().list);

    await expect(steps).toHaveValue("[]");

    await expect(load).toBeDisabled(); // nothing edited yet

    // not a json
    await steps.fill("[ not json");

    await expect(load).toBeEnabled();

    await load.click();

    await expect(error).toContainText("not a valid json");

    expect(await list()).toEqual([]);

    // json, but not a list of steps
    await steps.fill('{"a": 1}');

    await expect(error).toHaveCount(0); // editing hides the old error

    await load.click();

    await expect(error).toHaveText("json should be an array of steps");

    await steps.fill('[["gotowordright"], 5]');

    await load.click();

    await expect(error).toContainText("step 2 should be");

    expect(await list()).toEqual([]);

    // cancel: back to the current macro
    await cancel.click();

    await expect(steps).toHaveValue("[]");

    await expect(error).toHaveCount(0);

    await expect(load).toBeDisabled();

    // valid macro (format doesn't matter, it is formatted after load)
    const makro = [
      ["_delegation_typefind", { needle: "ujm", wrap: true, caseSensitive: false, wholeWord: false, regExp: false }],
      ["gotoright"],
      "-",
      ["golinedown"],
      ["gotolinestart"],
    ];

    await steps.fill(JSON.stringify(makro, null, 4));

    await load.click();

    await expect(error).toHaveCount(0);

    await expect(count).toHaveText("5");

    await expect(load).toBeDisabled();

    expect(await list()).toEqual(makro);

    await expect(steps).toHaveValue(`[
  ["_delegation_typefind",{"needle":"ujm","wrap":true,"caseSensitive":false,"wholeWord":false,"regExp":false}],
  ["gotoright"],
  "-",
  ["golinedown"],
  ["gotolinestart"]
]`);

    // loaded macro can be played
    await page.getByTestId("macro-play").click();

    await page.getByTestId("macro-play").click();

    const lines = await page.evaluate(() => window.editors.one.editor.getValue().split("\n").slice(0, 3));

    expect(lines).toEqual([
      "aaa abc ujm- ddd ujm yhn hhh ol end ghj aaa",
      "bbb abc ujm- ddd ujm yhn ol end ghj bbb",
      "ccc ujm ddd ujm yhn ol end ghj ccc",
    ]);

    // ... and it is visible in the window of step by step player
    await page.getByTestId("macro-stepper-toggle").click();

    await expect(page.getByTestId("macro-stepper-step")).toHaveCount(5);
  });

  /**
   * Sizes of both floating boxes (recorded steps, step by step player) are kept in localStorage
   */
  test("sizes of both boxes are remembered after reload", async ({ page }) => {
    await page.goto(`/pages/macro/002multi_tabs/index.html?clicksecure`);

    const open = async () => {
      await page.getByTestId("macro-steps-toggle").click();

      await page.getByTestId("macro-stepper-toggle").click();

      await expect(page.getByTestId("macro-steps-box")).toBeVisible();

      await expect(page.getByTestId("macro-stepper-box")).toBeVisible();
    };

    const sizes = async () => {
      const steps = await page.getByTestId("macro-steps-box").boundingBox();

      const stepper = await page.getByTestId("macro-stepper-box").boundingBox();

      return [steps.width, steps.height, stepper.width, stepper.height].map(Math.round);
    };

    const drag = async (testid, dx, dy) => {
      const handle = await page.getByTestId(testid).boundingBox();

      const x = handle.x + handle.width / 2;

      const y = handle.y + handle.height / 2;

      await page.mouse.move(x, y);

      await page.mouse.down();

      await page.mouse.move(x + dx, y + dy, { steps: 5 });

      await page.mouse.up();
    };

    await open();

    const [w1, h1, w2, h2] = await sizes();

    await drag("macro-steps-resize", -70, -30); // top left corner: left and up = bigger

    await drag("macro-stepper-resize", -40, -60); // bottom left corner: left = wider, up = lower

    const resized = await sizes();

    expect(resized).toEqual([w1 + 70, h1 + 30, w2 + 40, h2 - 60]);

    await page.reload();

    await open();

    expect(await sizes()).toEqual(resized);
  });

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
