// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Sizes of both floating boxes - panel with recorded steps (RecordedSteps.jsx) and step by step window
 * (StepPlayer.jsx) - are kept in localStorage.
 * Checked: both boxes are resized by dragging their handles, and after reload of the page they open
 * with the same sizes.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.boxes_sizes_remembered.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.boxes_sizes_remembered.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.boxes_sizes_remembered.e2e.js
 */

test.describe("adeeditor makro", () => {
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
});
