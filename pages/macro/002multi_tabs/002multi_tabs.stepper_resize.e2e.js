// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Resizing of the step by step window (StepPlayer.jsx) by dragging the handle in its bottom left corner.
 * Checked: state with no macro ("nothing recorded", button "next" disabled), width and height grow by the distance
 * of the drag, top right corner stays in place, the window closes with the same button which opened it.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.stepper_resize.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.stepper_resize.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.stepper_resize.e2e.js
 */

test.describe("adeeditor makro", () => {
  /**
   * Window is pinned to the top right corner, so it is resized with the handle in its bottom left corner
   */
  test("step by step: resize by dragging bottom left corner", async ({ page }) => {
    await page.goto(`/pages/macro/002multi_tabs/index.html?clicksecure`);

    await page.getByTestId("macro-stepper-toggle").click();

    const box = page.getByTestId("macro-stepper-box");

    await expect(box).toBeVisible();

    await expect(page.getByTestId("macro-stepper-counter")).toHaveText("nothing recorded");

    await expect(page.getByTestId("macro-stepper-next")).toBeDisabled();

    const before = await box.boundingBox();

    const handle = await page.getByTestId("macro-stepper-resize").boundingBox();

    const x = handle.x + handle.width / 2;

    const y = handle.y + handle.height / 2;

    await page.mouse.move(x, y);

    await page.mouse.down();

    await page.mouse.move(x - 80, y + 50, { steps: 5 });

    await page.mouse.up();

    const after = await box.boundingBox();

    expect(Math.round(after.width - before.width)).toEqual(80);

    expect(Math.round(after.height - before.height)).toEqual(50);

    // top right corner didn't move
    expect(Math.round(after.x + after.width)).toEqual(Math.round(before.x + before.width));

    expect(Math.round(after.y)).toEqual(Math.round(before.y));

    // closing with the same button
    await page.getByTestId("macro-stepper-toggle").click();

    await expect(box).toHaveCount(0);
  });
});
