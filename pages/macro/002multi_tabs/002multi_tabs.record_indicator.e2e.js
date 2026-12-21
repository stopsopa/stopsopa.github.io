// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Indicator of recording: dot inside the record button (MacroControls.jsx).
 * Checked: dot is green and not animated when not recording, red and pulsing (css animation) while recording,
 * and back to green without animation after recording is switched off.
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.record_indicator.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.record_indicator.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.record_indicator.e2e.js
 */

test.describe("adeeditor makro", () => {
  test("record button: red pulsing dot while recording", async ({ page }) => {
    await page.goto("/pages/macro/002multi_tabs/index.html?clicksecure");

    const record = page.getByTestId("macro-record");

    const dot = page.getByTestId("macro-record-dot");

    const look = () =>
      dot.evaluate((el) => {
        const style = getComputedStyle(el);

        return {
          color: style.backgroundColor,
          animation: style.animationName,
        };
      });

    await expect(dot).toBeVisible();

    await expect(dot).toHaveAttribute("data-state", "off");

    expect(await look()).toEqual({ color: "rgb(19, 105, 19)", animation: "none" });

    await record.click();

    await expect(dot).toHaveAttribute("data-state", "on");

    expect(await look()).toEqual({ color: "rgb(217, 48, 37)", animation: "macro_controls_pulse" });

    await record.click();

    await expect(dot).toHaveAttribute("data-state", "off");

    expect(await look()).toEqual({ color: "rgb(19, 105, 19)", animation: "none" });
  });
});
