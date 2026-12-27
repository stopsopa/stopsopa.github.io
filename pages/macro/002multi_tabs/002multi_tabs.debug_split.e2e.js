// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Border between the two boxes of the debug panel of the macro (MacroDebug.jsx): step by step player (upper)
 * and recorded steps as json (lower), on both pages of the editor: 002multi_tabs and 003next.
 * Checked: by default both boxes have the same height, dragging the border up makes the upper box lower
 * and the lower box taller by the same distance (and the opposite when dragged down), boxes still fill the panel,
 * and the division is remembered after reload.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.debug_split.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.debug_split.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.debug_split.e2e.js
 */

test.describe("adeeditor makro", () => {
  for (const url of [
    "/pages/macro/002multi_tabs/index.html?clicksecure",
    "/pages/macro/003next/index.html?clicksecure",
  ]) {
    test(`debug panel: border between the boxes can be dragged up and down: ${url}`, async ({ page }) => {
      await page.goto(url);

      await page.getByTestId("macro-debug-toggle").click();

      const stepper = page.getByTestId("macro-stepper-box");

      const steps = page.getByTestId("macro-steps-box");

      const split = page.getByTestId("macro-debug-split");

      await expect(split).toBeVisible();

      const heights = async () => {
        const top = await stepper.boundingBox();

        const bottom = await steps.boundingBox();

        return { top: top.height, bottom: bottom.height, end: bottom.y + bottom.height };
      };

      const drag = async (distance) => {
        const handle = await split.boundingBox();

        const x = handle.x + handle.width / 2;

        const y = handle.y + handle.height / 2;

        await page.mouse.move(x, y);

        await page.mouse.down();

        await page.mouse.move(x, y + distance, { steps: 5 });

        await page.mouse.up();
      };

      const start = await heights();

      expect(Math.abs(start.top - start.bottom)).toBeLessThan(2); // the same height by default

      // up: upper box lower, lower box taller
      await drag(-100);

      const up = await heights();

      expect(Math.abs(up.top - (start.top - 100))).toBeLessThan(3);

      expect(Math.abs(up.bottom - (start.bottom + 100))).toBeLessThan(3);

      expect(Math.abs(up.end - start.end)).toBeLessThan(2); // still down to the bottom of the panel

      // down: the opposite
      await drag(160);

      const down = await heights();

      expect(Math.abs(down.top - (start.top + 60))).toBeLessThan(3);

      expect(Math.abs(down.bottom - (start.bottom - 60))).toBeLessThan(3);

      // remembered
      await page.reload();

      await page.getByTestId("macro-debug-toggle").click();

      await expect(split).toBeVisible();

      const reloaded = await heights();

      expect(Math.abs(reloaded.top - down.top)).toBeLessThan(2);

      expect(Math.abs(reloaded.bottom - down.bottom)).toBeLessThan(2);
    });
  }
});
