// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Loading a macro pasted as json into the textarea of the panel with recorded steps (RecordedSteps.jsx).
 * Checked: button "load" is enabled only when something was edited, wrong input is rejected with a reason
 * (not a json, not an array, wrong shape of a step) and the current macro stays untouched, "cancel" drops the edit,
 * valid json becomes the current macro (formatted in the textarea, counted), can be played
 * and is visible in the step by step window.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.steps_panel_paste_json.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.steps_panel_paste_json.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.steps_panel_paste_json.e2e.js
 */

import text from "./sampleText.js";

test.describe("adeeditor makro", () => {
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
});
