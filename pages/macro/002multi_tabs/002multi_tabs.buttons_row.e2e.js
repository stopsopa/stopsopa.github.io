// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Layout of the buttons of the macro feature (MacroControls.jsx) on both pages of the editor:
 * 002multi_tabs and 003next.
 * Checked: record, play, "step by step" and "show steps" are in one row (not one under another), have the same height,
 * don't overlap, play and "step by step" are stuck together as one group, and buttons are the small gcp-css ones.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.buttons_row.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.buttons_row.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.buttons_row.e2e.js
 */

test.describe("adeeditor makro", () => {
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
});
