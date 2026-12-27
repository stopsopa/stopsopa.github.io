// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Layout of the debug panel of the macro (MacroDebug.jsx) on both pages of the editor: 002multi_tabs and 003next.
 * Checked: closed by default, button "debug" opens it on the right side of the viewport in full height,
 * both boxes (step by step player above, recorded steps as json below) are inside and share its height,
 * the editor (003next: header, editors need login there) is moved to the left (not covered by the panel), boundary can be dragged left/right
 * and the editor follows it, width is remembered after reload, closing the panel gives the place back to the editor.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.debug_panel_layout.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.debug_panel_layout.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.debug_panel_layout.e2e.js
 */

test.describe("adeeditor makro", () => {
  for (const url of [
    "/pages/macro/002multi_tabs/index.html?clicksecure",
    "/pages/macro/003next/index.html?clicksecure",
  ]) {
    test(`debug panel: on the right, page moved to the left, boundary draggable: ${url}`, async ({ page }) => {
      await page.goto(url);

      // width without the vertical scrollbar of the page: position: fixed is laid out inside of it.
      // Headed browser has classic scrollbar taking 15px (in headless mode scrollbars take no space), and it shows up
      // only when the page gets taller than the window - e.g. after the panel made it narrower. So measured when needed.
      const viewport = () =>
        page.evaluate(() => ({
          width: document.documentElement.clientWidth,
          height: window.innerHeight,
        }));

      const toggle = page.getByTestId("macro-debug-toggle");

      const panel = page.getByTestId("macro-debug-panel");

      // 003next renders editors only after login (firebase), there the header is measured instead of the editor
      const selector = url.includes("002multi_tabs") ? ".ace_editor" : "body > header";

      const editor = page.locator(selector).first();

      await expect(editor).toBeVisible();

      // right edge of the first editor (or header) and of the whole page (body)
      const edges = () =>
        page.evaluate(
          (selector) => ({
            editor: Math.round(document.querySelector(selector).getBoundingClientRect().right),
            body: Math.round(document.body.getBoundingClientRect().right),
          }),
          selector
        );

      await expect(panel).toHaveCount(0); // closed by default

      const closed = await edges();

      await toggle.click();

      await expect(panel).toBeVisible();

      let box = await panel.boundingBox();

      // right side of the viewport, full height
      expect(Math.round(box.y)).toEqual(0);

      expect(Math.round(box.height)).toEqual((await viewport()).height);

      expect(Math.round(box.x + box.width)).toEqual((await viewport()).width);

      // both boxes inside of the panel, one above another, sharing the height
      const stepper = await page.getByTestId("macro-stepper-box").boundingBox();

      const steps = await page.getByTestId("macro-steps-box").boundingBox();

      for (const inner of [stepper, steps]) {
        expect(inner.x).toBeGreaterThanOrEqual(box.x);

        expect(inner.x + inner.width).toBeLessThanOrEqual(box.x + box.width);

        expect(inner.y + inner.height).toBeLessThanOrEqual(box.y + box.height);
      }

      expect(steps.y).toBeGreaterThanOrEqual(stepper.y + stepper.height);

      expect(Math.abs(steps.height - stepper.height)).toBeLessThan(2);

      expect(Math.abs(steps.width - stepper.width)).toBeLessThan(2);

      // the page is moved to the left: ends where the panel starts
      const pageEndsAtPanel = async () => {
        const current = await panel.boundingBox();

        const e = await edges();

        return e.body === Math.round(current.x) && e.editor <= Math.round(current.x);
      };

      await expect.poll(pageEndsAtPanel).toEqual(true);

      expect((await edges()).editor).toBeLessThan(closed.editor);

      // dragging the boundary to the left: wider panel, narrower page
      const handle = await page.getByTestId("macro-debug-resize").boundingBox();

      const startX = handle.x + handle.width / 2;

      const startY = handle.y + handle.height / 2;

      await page.mouse.move(startX, startY);

      await page.mouse.down();

      await page.mouse.move(startX - 150, startY, { steps: 5 });

      await page.mouse.up();

      const wider = await panel.boundingBox();

      expect(Math.abs(wider.width - (box.width + 150))).toBeLessThan(2);

      expect(Math.round(wider.x + wider.width)).toEqual((await viewport()).width);

      await expect.poll(pageEndsAtPanel).toEqual(true);

      // ... and to the right: narrower panel
      await page.mouse.move(startX - 150, startY);

      await page.mouse.down();

      await page.mouse.move(startX - 50, startY, { steps: 5 });

      await page.mouse.up();

      const narrower = await panel.boundingBox();

      expect(Math.abs(narrower.width - (box.width + 50))).toBeLessThan(2);

      await expect.poll(pageEndsAtPanel).toEqual(true);

      // width is remembered
      await page.reload();

      await page.getByTestId("macro-debug-toggle").click();

      await expect(panel).toBeVisible();

      box = await panel.boundingBox();

      expect(Math.abs(box.width - narrower.width)).toBeLessThan(2);

      // closing gives the place back to the page
      await page.getByTestId("macro-debug-toggle").click();

      await expect(panel).toHaveCount(0);

      await expect.poll(edges).toEqual(closed);
    });
  }
});
