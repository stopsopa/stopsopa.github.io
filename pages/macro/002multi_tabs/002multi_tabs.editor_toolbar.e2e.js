// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Bar with settings of the editor (EditorToolbar.jsx): language dropdown and wrap checkbox drawn as a part
 * of ACE editor (theme idle_fingers) instead of native light controls.
 * Checked: the bar sits directly on the top of the editor with the same width, is dark with monospace font,
 * dropdown and checkbox are restyled (no native look), dropdown changes the mode of the editor,
 * checkbox switches wrapping of the editor and the value next to it follows ("false" / "true").
 *
 * /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.editor_toolbar.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/002multi_tabs/002multi_tabs.editor_toolbar.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/002multi_tabs/002multi_tabs.editor_toolbar.e2e.js
 */

test.describe("adeeditor makro", () => {
  test("editor toolbar: lang dropdown and wrap checkbox look like a part of the editor and work", async ({ page }) => {
    await page.goto("/pages/macro/002multi_tabs/index.html?clicksecure");

    await page.waitForFunction(() => window.editors && window.editors.one);

    const toolbar = page.getByTestId("editor-toolbar").first();

    const lang = page.getByTestId("editor-lang").first();

    const wrap = page.getByTestId("editor-wrap").first();

    const editor = page.locator(".ace_editor").first();

    await expect(toolbar).toBeVisible();

    // attached to the top of the editor, the same width
    const bar = await toolbar.boundingBox();

    const ace = await editor.boundingBox();

    expect(Math.abs(bar.y + bar.height - ace.y)).toBeLessThan(2);

    expect(Math.abs(bar.x - ace.x)).toBeLessThan(2);

    expect(Math.abs(bar.width - ace.width)).toBeLessThan(2);

    // dark like the gutter of the editor, monospace like the code
    await expect(toolbar).toHaveCSS("background-color", "rgb(59, 59, 59)");

    expect(await toolbar.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("monospace");

    // restyled, not native controls
    await expect(lang).toHaveCSS("appearance", "none");

    await expect(lang).toHaveCSS("color", "rgb(165, 194, 97)");

    await expect(wrap).toHaveCSS("appearance", "none");

    // dropdown changes the mode of the editor
    const mode = () => page.evaluate(() => window.editors.one.editor.session.getMode().$id);

    await expect(lang).toHaveValue("javascript");

    await lang.selectOption("python");

    await expect.poll(mode).toEqual("ace/mode/python");

    await lang.selectOption("javascript");

    await expect.poll(mode).toEqual("ace/mode/javascript");

    // checkbox switches wrapping
    const wrapping = () => page.evaluate(() => window.editors.one.editor.session.getUseWrapMode());

    const initial = await wrap.isChecked();

    expect(await wrapping()).toEqual(initial);

    await expect(toolbar).toContainText(initial ? "true" : "false");

    await wrap.click();

    await expect.poll(wrapping).toEqual(!initial);

    await expect(toolbar).toContainText(initial ? "false" : "true");

    await wrap.click();

    await expect.poll(wrapping).toEqual(initial);
  });
});
