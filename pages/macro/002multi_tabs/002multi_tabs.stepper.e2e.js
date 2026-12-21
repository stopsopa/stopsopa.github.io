// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Playing the macro step by step in the window in the top right corner of the viewport (StepPlayer.jsx),
 * opened with the right button of the group [ play | step by step ].
 * Checked: closed by default, position of the window, the step about to be executed is always highlighted,
 * button "next" executes exactly one step (cursor / text of the editor after each press) and highlights the following one,
 * after the last step it goes back to the first, button "restart", and that "play" still runs the whole macro.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.stepper.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.stepper.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.stepper.e2e.js
 */

import text from "./sampleText.js";

test.describe("adeeditor makro", () => {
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
});
