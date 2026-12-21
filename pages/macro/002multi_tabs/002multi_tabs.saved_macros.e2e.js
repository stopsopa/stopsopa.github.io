// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Library of saved macros in the debug panel of the macro (MacroDebug.jsx, MacroSaved.jsx, MacroForm.jsx),
 * on page 002multi_tabs where the storage is localStorage (macroLibrary.jsx, "local").
 * NOTICE: storage "customState" (003next, signed in user) is not covered - there is no user to sign in in tests.
 * Checked:
 *   - navigation [ debug | saved ] on the top of the panel switches between the debugger and the list
 *   - "save" in the debugger opens the form prepopulated with its steps, title is required, steps are validated,
 *     saved macro lands on the list and the debugger holds it (its title next to the navigation)
 *   - menu of a row (button with three dots): edit, debug, clone, delete
 *   - "debug" loads the saved macro into the debugger, there "save" is replaced with "edit" which opens the form
 *     of that macro with steps as they are in the debugger -> update
 *   - "x" next to the title lets the saved macro go: debugger is fresh again ("save")
 *   - "create" above the list, "clone", "edit" from the list, "delete" with confirmation (no / yes)
 *   - saved macros survive reload of the page and can be played after loading
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.saved_macros.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.saved_macros.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.saved_macros.e2e.js
 */

import text from "./sampleText.js";

test.describe("adeeditor makro", () => {
  test("debug panel: saved macros - save, list, edit, debug, clone, delete", async ({ page }) => {
    await page.goto("/pages/macro/002multi_tabs/index.html?clicksecure");

    const prepare = async () => {
      await page.waitForFunction(() => window.tool && window.editors && window.editors.one);

      await page.evaluate((data) => {
        const editor = window.editors.one.editor;

        editor.setValue(data);

        editor.selection.moveTo(0, 0);
      }, text);

      await page.keyboard.press("Meta+J"); // to focus on first ace editor

      await page.getByTestId("macro-debug-toggle").click();
    };

    const list = () => page.evaluate(() => window.tool.list().list);

    // the list is loaded from the storage after it is shown: compared with waiting
    const titles = page.getByTestId("macro-saved-title");

    const navDebug = page.getByTestId("macro-debug-nav-debug");

    const navSaved = page.getByTestId("macro-debug-nav-saved");

    const save = page.getByTestId("macro-steps-save");

    const form = page.getByTestId("macro-form");

    const formTitle = page.getByTestId("macro-form-title");

    const formSteps = page.getByTestId("macro-form-steps");

    const submit = page.getByTestId("macro-form-submit");

    const savedBox = page.getByTestId("macro-saved-box");

    const editing = page.getByTestId("macro-debug-editing");

    // opens the menu of the row with given title and presses one of its actions
    const menu = async (title, action) => {
      const row = page.getByTestId("macro-saved-row").filter({ hasText: title });

      await row.getByTestId("macro-saved-menu-button").click();

      await expect(page.getByTestId("macro-saved-menu")).toBeVisible();

      await page.getByTestId(`macro-saved-${action}`).click();

      await expect(page.getByTestId("macro-saved-menu")).toBeHidden();
    };

    await prepare();

    await page.evaluate(() => window.tool.injectList([["gotowordright"], "-", ["gotolineend"], "+"]));

    // ---------- navigation: empty list
    await expect(page.getByTestId("macro-stepper-box")).toBeVisible();

    await navSaved.click();

    await expect(savedBox).toBeVisible();

    await expect(page.getByTestId("macro-stepper-box")).toHaveCount(0);

    await expect(page.getByTestId("macro-saved-count")).toHaveText("saved macros: 0");

    await navDebug.click();

    await expect(page.getByTestId("macro-stepper-box")).toBeVisible();

    await expect(savedBox).toHaveCount(0);

    // ---------- save from the debugger: form prepopulated with the steps
    await expect(save).toHaveText("save");

    await expect(editing).toHaveCount(0);

    await save.click();

    await expect(form).toBeVisible();

    await expect(page.getByTestId("macro-form-heading")).toHaveText("new macro");

    await expect(formTitle).toHaveValue("");

    await expect(formSteps).toHaveValue(`[
  ["gotowordright"],
  "-",
  ["gotolineend"],
  "+"
]`);

    // title is required
    await submit.click();

    await expect(page.getByTestId("macro-form-title-error")).toBeVisible();

    await expect(page.getByTestId("macro-form-title-error")).toHaveText("title is required");

    // steps are validated
    await formTitle.fill("dash and plus");

    await formSteps.fill('{"not": "array"}');

    await submit.click();

    await expect(page.getByTestId("macro-form-title-error")).toBeHidden();

    await expect(page.getByTestId("macro-form-steps-error")).toHaveText("json should be an array of steps");

    await formSteps.fill('[["gotowordright"], "-", ["gotolineend"], "+"]');

    await submit.click();

    // saved: on the list, and the debugger holds it
    await expect(savedBox).toBeVisible();

    await expect(titles).toHaveText(["dash and plus"]);

    await expect(page.getByTestId("macro-saved-count")).toHaveText("saved macros: 1");

    await expect(editing).toHaveText("dash and plus");

    // ---------- debugger holds the saved macro: "edit" instead of "save", update with steps of the debugger
    await navDebug.click();

    await expect(save).toHaveText("edit");

    await page.getByTestId("macro-stepper-remove").nth(1).click(); // removes "-"

    expect(await list()).toEqual([["gotowordright"], ["gotolineend"], "+"]);

    await save.click();

    await expect(page.getByTestId("macro-form-heading")).toHaveText("edit macro");

    await expect(formTitle).toHaveValue("dash and plus");

    await expect(formSteps).toHaveValue(`[
  ["gotowordright"],
  ["gotolineend"],
  "+"
]`);

    await expect(submit).toHaveText("update");

    await formTitle.fill("only plus");

    await submit.click();

    await expect(titles).toHaveText(["only plus"]); // updated, not a second one

    await expect(editing).toHaveText("only plus");

    // ---------- cancel of the form goes back where it was opened from
    await navDebug.click();

    await save.click();

    await page.getByTestId("macro-form-cancel").click();

    await expect(page.getByTestId("macro-stepper-box")).toBeVisible();

    // ---------- "x" lets the saved macro go: fresh debugger
    await page.getByTestId("macro-debug-detach").click();

    await expect(editing).toHaveCount(0);

    await expect(save).toHaveText("save");

    expect(await list()).toEqual([["gotowordright"], ["gotolineend"], "+"]); // steps stay

    // ---------- create above the list: empty form
    await navSaved.click();

    await page.getByTestId("macro-saved-create").click();

    await expect(formTitle).toHaveValue("");

    await expect(formSteps).toHaveValue("[]");

    await formTitle.fill("end of line");

    await formSteps.fill('[["gotolineend"], "!"]');

    await submit.click();

    await expect(titles).toHaveText(["end of line", "only plus"]); // sorted by title

    await expect(editing).toHaveCount(0); // created from the list: debugger not touched

    // ---------- clone
    await menu("only plus", "clone");

    await expect(page.getByTestId("macro-form-heading")).toHaveText("new macro");

    await expect(formTitle).toHaveValue("only plus (copy)");

    await expect(formSteps).toHaveValue(`[
  ["gotowordright"],
  ["gotolineend"],
  "+"
]`);

    await submit.click();

    await expect(titles).toHaveText(["end of line", "only plus", "only plus (copy)"]);

    // ---------- edit from the list
    await menu("only plus (copy)", "edit");

    await expect(page.getByTestId("macro-form-heading")).toHaveText("edit macro");

    await formTitle.fill("zzz clone");

    await page.getByTestId("macro-form-cancel").click();

    await expect(titles).toHaveText(["end of line", "only plus", "only plus (copy)"]); // cancel: nothing changed

    await menu("only plus (copy)", "edit");

    await formTitle.fill("zzz clone");

    await submit.click();

    await expect(titles).toHaveText(["end of line", "only plus", "zzz clone"]);

    // ---------- delete with confirmation
    await menu("zzz clone", "delete");

    const confirm = page.getByTestId("macro-saved-delete-confirm");

    await expect(confirm).toBeVisible();

    await expect(confirm).toContainText("zzz clone");

    await page.getByTestId("macro-saved-delete-no").click();

    await expect(confirm).toBeHidden();

    await expect(titles).toHaveText(["end of line", "only plus", "zzz clone"]);

    await menu("zzz clone", "delete");

    await page.getByTestId("macro-saved-delete-yes").click();

    await expect(confirm).toBeHidden();

    await expect(page.getByTestId("macro-saved-row")).toHaveCount(2);

    await expect(titles).toHaveText(["end of line", "only plus"]);

    // ---------- saved macros survive reload, "debug" loads one into the debugger and it can be played
    await page.reload();

    await prepare();

    expect(await list()).toEqual([]);

    await navSaved.click();

    await expect(titles).toHaveText(["end of line", "only plus"]);

    await menu("end of line", "debug");

    await expect(page.getByTestId("macro-stepper-box")).toBeVisible();

    await expect(editing).toHaveText("end of line");

    await expect(save).toHaveText("edit");

    expect(await list()).toEqual([["gotolineend"], "!"]);

    await expect(page.getByTestId("macro-stepper-step")).toHaveCount(2);

    await page.getByTestId("macro-play").click();

    const firstLine = await page.evaluate(() => window.editors.one.editor.session.getLine(0));

    expect(firstLine).toEqual("aaa abc ujm ddd ujm yhn hhh ol end ghj aaa!");

    // ---------- deleting the macro held by the debugger lets it go
    await navSaved.click();

    await menu("end of line", "delete");

    await page.getByTestId("macro-saved-delete-yes").click();

    await expect(page.getByTestId("macro-saved-row")).toHaveCount(1);

    await expect(editing).toHaveCount(0);

    // ---------- start of a new recording lets the saved macro go too
    await menu("only plus", "debug");

    await expect(editing).toHaveText("only plus");

    await page.getByTestId("macro-record").click();

    await page.locator('[data-record="1"]').first().waitFor();

    await expect(editing).toHaveCount(0);

    await expect(save).toHaveText("save");
  });
});
