// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Resizing of the panel with recorded steps (RecordedSteps.jsx) by dragging the handle in its top left corner.
 * Checked: width and height grow by the distance of the drag, bottom right corner stays in place,
 * mouse moved after release changes nothing, textarea follows the size of the panel.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.steps_panel_resize.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.steps_panel_resize.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.steps_panel_resize.e2e.js
 */

test.describe("adeeditor makro", () => {
  /**
   * Panel is anchored to the bottom right corner, so it is resized with the handle in its top left corner
   */
  test("panel with recorded steps: resize by dragging top left corner", async ({ page }) => {
    await page.goto(`/pages/macro/002multi_tabs/index.html?clicksecure`);

    await page.getByTestId("macro-steps-toggle").click();

    const box = page.getByTestId("macro-steps-box");

    await expect(box).toBeVisible();

    const before = await box.boundingBox();

    const handle = await page.getByTestId("macro-steps-resize").boundingBox();

    const x = handle.x + handle.width / 2;

    const y = handle.y + handle.height / 2;

    await page.mouse.move(x, y);

    await page.mouse.down();

    await page.mouse.move(x - 100, y - 60, { steps: 5 });

    await page.mouse.up();

    const after = await box.boundingBox();

    expect(Math.round(after.width - before.width)).toEqual(100);

    expect(Math.round(after.height - before.height)).toEqual(60);

    // bottom right corner didn't move
    expect(Math.round(after.x + after.width)).toEqual(Math.round(before.x + before.width));

    expect(Math.round(after.y + after.height)).toEqual(Math.round(before.y + before.height));

    // moving the mouse after release doesn't resize anymore
    await page.mouse.move(x - 200, y - 200);

    const later = await box.boundingBox();

    expect(later).toEqual(after);

    // textarea follows the size of the panel
    const textarea = await page.getByTestId("macro-steps").boundingBox();

    expect(textarea.height).toBeGreaterThan(before.height);
  });
});
