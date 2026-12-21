// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Button "copy" of the box with recorded steps (RecordedSteps.jsx) in the debug panel of the macro (MacroDebug.jsx).
 * Checked: json of the current macro lands in the clipboard exactly as shown in the textarea,
 * the button confirms it with label "copied", and copied text loaded back gives the same macro.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.debug_copy.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.debug_copy.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.debug_copy.e2e.js
 */

test.describe("adeeditor makro", () => {
  test("debug panel: copy recorded steps as json", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);

    await page.goto("/pages/macro/002multi_tabs/index.html?clicksecure");

    const list = [["gotowordright"], "-", ["gotolineend"], ["paste", { text: "x" }]];

    await page.waitForFunction(() => window.tool);

    await page.evaluate((list) => window.tool.injectList(list), list);

    await page.getByTestId("macro-debug-toggle").click();

    const steps = page.getByTestId("macro-steps");

    const copy = page.getByTestId("macro-steps-copy");

    const expected = `[
  ["gotowordright"],
  "-",
  ["gotolineend"],
  ["paste",{"text":"x"}]
]`;

    await expect(steps).toHaveValue(expected);

    await expect(copy).toHaveText("copy");

    await copy.click();

    await expect(copy).toHaveText("copied");

    const clipboard = await page.evaluate(() => navigator.clipboard.readText());

    expect(clipboard).toEqual(expected);

    expect(JSON.parse(clipboard)).toEqual(list);

    // copied text loaded back: the same macro
    await page.evaluate(() => window.tool.injectList([]));

    await expect(steps).toHaveValue("[]");

    await steps.fill(clipboard);

    await page.getByTestId("macro-steps-load").click();

    await expect(page.getByTestId("macro-steps-count")).toHaveText("4");

    const loaded = await page.evaluate(() => window.tool.list().list);

    expect(loaded).toEqual(list);
  });
});
