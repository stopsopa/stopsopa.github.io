// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Editing the list of steps in the debugger (StepPlayer.jsx, upper box of the debug panel of the macro).
 * Checked: "x" of a row removes that step from the current macro and the highlight stays on the same step,
 * a step written by hand as json is added above (becomes the highlighted one) or below the highlighted step,
 * wrong json is rejected with a reason and changes nothing, json in the lower box follows every change,
 * and the edited macro is what "play" executes.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.debug_edit_steps.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.debug_edit_steps.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.debug_edit_steps.e2e.js
 */

import text from "./sampleText.js";

test.describe("adeeditor makro", () => {
  test("debug panel: remove steps and add steps by hand", async ({ page }) => {
    await page.goto("/pages/macro/002multi_tabs/index.html?clicksecure");

    await page.waitForFunction(() => window.tool && window.editors && window.editors.one);

    await page.evaluate((data) => {
      const editor = window.editors.one.editor;

      editor.setValue(data);

      editor.selection.moveTo(0, 0);

      window.tool.injectList([["gotowordright"], "-", ["gotolineend"], "+"]);
    }, text);

    await page.keyboard.press("Meta+J"); // to focus on first ace editor

    await page.getByTestId("macro-debug-toggle").click();

    const rows = page.getByTestId("macro-stepper-step");

    const input = page.getByTestId("macro-stepper-add-input");

    const error = page.getByTestId("macro-stepper-add-error");

    const list = () => page.evaluate(() => window.tool.list().list);

    const states = () => rows.evaluateAll((all) => all.map((row) => row.getAttribute("data-state")));

    await expect(rows).toHaveCount(4);

    // highlight the third step, then remove the second one: highlight stays on ["gotolineend"]
    await rows.nth(2).click();

    expect(await states()).toEqual(["done", "done", "next", "waiting"]);

    await page.getByTestId("macro-stepper-remove").nth(1).click();

    await expect(rows).toHaveCount(3);

    expect(await list()).toEqual([["gotowordright"], ["gotolineend"], "+"]);

    expect(await states()).toEqual(["done", "next", "waiting"]);

    await expect(page.getByTestId("macro-stepper-current")).toHaveText('["gotolineend"]');

    // wrong json: rejected, nothing changes
    await input.fill('["gotolineend"');

    await page.getByTestId("macro-stepper-add-below").click();

    await expect(error).toBeVisible();

    await expect(error).toContainText("not a valid json");

    expect(await list()).toEqual([["gotowordright"], ["gotolineend"], "+"]);

    await input.fill("");

    await page.getByTestId("macro-stepper-add-above").click();

    await expect(error).toContainText("write a step as json");

    // above: before the highlighted step, new step becomes the highlighted one
    await input.fill('"="');

    await page.getByTestId("macro-stepper-add-above").click();

    await expect(rows).toHaveCount(4);

    await expect(error).toBeHidden();

    await expect(input).toHaveValue("");

    expect(await list()).toEqual([["gotowordright"], "=", ["gotolineend"], "+"]);

    expect(await states()).toEqual(["done", "next", "waiting", "waiting"]);

    // below: after the highlighted step, highlight stays
    await input.fill('["gotowordright"]');

    await page.getByTestId("macro-stepper-add-below").click();

    expect(await list()).toEqual([["gotowordright"], "=", ["gotowordright"], ["gotolineend"], "+"]);

    expect(await states()).toEqual(["done", "next", "waiting", "waiting", "waiting"]);

    // json in the lower box follows
    await expect(page.getByTestId("macro-steps")).toHaveValue(`[
  ["gotowordright"],
  "=",
  ["gotowordright"],
  ["gotolineend"],
  "+"
]`);

    await expect(page.getByTestId("macro-steps-count")).toHaveText("5");

    // the edited macro is what play executes
    await page.getByTestId("macro-play").click();

    const firstLine = await page.evaluate(() => window.editors.one.editor.session.getLine(0));

    expect(firstLine).toEqual("aaa= abc ujm ddd ujm yhn hhh ol end ghj aaa+");

    // removing everything: empty debugger
    for (let i = 0; i < 5; i += 1) {
      await page.getByTestId("macro-stepper-remove").first().click();
    }

    await expect(rows).toHaveCount(0);

    await expect(page.getByTestId("macro-stepper-counter")).toHaveText("nothing recorded");

    // ... and a step can be added to the empty list
    await input.fill('["gotolineend"]');

    await page.getByTestId("macro-stepper-add-below").click();

    expect(await list()).toEqual([["gotolineend"]]);
  });
});
