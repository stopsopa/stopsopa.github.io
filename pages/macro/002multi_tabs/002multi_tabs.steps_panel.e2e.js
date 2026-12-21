// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Panel with recorded steps in the bottom right corner of the viewport (RecordedSteps.jsx).
 * Checked: hidden by default, shown/hidden with the button "show steps", position: fixed, textarea and counter
 * follow the recording live (step by step as commands are executed), steps stay after recording is switched off
 * and after hiding and showing the panel again.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.steps_panel.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.steps_panel.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.steps_panel.e2e.js
 */

import text from "./sampleText.js";

test.describe("adeeditor makro", () => {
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
});
