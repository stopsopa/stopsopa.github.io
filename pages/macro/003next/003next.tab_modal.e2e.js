// const { test, expect } = require("@playwright/test");
import { test, expect } from "@playwright/test";

/**
 * Modal with the form of a tab on page 003next (TabModal.jsx): project modal (PopoverModal) with gcp-css field
 * and buttons, used to create a tab and to edit (rename / delete) one.
 * NOTICE: there is no signed in user in tests, so nothing is stored - only what happens on the page is checked.
 * Checked:
 *   - "+" opens the modal "Create tab" (not rendered as the old popup: element popover-modal), field is focused,
 *     field and buttons have the look of gcp-css
 *   - empty label is rejected with an error, "cancel" and Esc close the modal without creating anything
 *   - "create" adds the tab, Enter in the field works the same
 *   - edit button of a tab opens the modal with its label, "save" renames the tab
 *   - "delete" is a button with only the trash icon, it asks in a popconfirm: "no" keeps the tab, "yes, delete" removes it
 *
 * /bin/bash playwright.sh -- pages/macro/003next/003next.tab_modal.e2e.js
 * PWDEBUG=1 /bin/bash playwright.sh -- pages/macro/003next/003next.tab_modal.e2e.js
 * /bin/bash playwright.sh --target docker -- pages/macro/003next/003next.tab_modal.e2e.js
 */

test.describe("adeeditor 003next", () => {
  test("tabs: create / edit / delete in the modal with gcp-css", async ({ page }) => {
    await page.goto("/pages/macro/003next/index.html?clicksecure");

    const open = page.getByTestId("tab-create-open");

    const modal = page.getByTestId("tab-create-modal");

    const field = page.getByTestId("tab-create-label");

    const submit = page.getByTestId("tab-create-submit");

    const error = page.getByTestId("tab-create-label-error");

    const tabs = page.getByTestId("tab-edit-open");

    await expect(open).toBeVisible();

    const before = await tabs.count();

    await expect(field).toBeHidden(); // modal is mounted, but closed

    // ---------- create: project modal, gcp-css
    await open.click();

    await expect(field).toBeVisible();

    await expect(field).toBeFocused();

    expect(await modal.evaluate((el) => el.tagName.toLowerCase())).toEqual("popover-modal");

    await expect(modal).toHaveClass(/gcp-css/);

    // look of gcp-css: primary button is blue with white text, the field sits in the wrapper with floating label
    await expect(submit).toHaveCSS("background-color", "rgb(26, 115, 232)");

    await expect(submit).toHaveCSS("color", "rgb(255, 255, 255)");

    await expect(page.getByTestId("tab-create-cancel")).toHaveCSS("color", "rgb(26, 115, 232)");

    expect(await field.evaluate((el) => el.parentElement.className)).toEqual("input-wrapper");

    // empty label is rejected
    await expect(error).toBeHidden();

    await submit.click();

    await expect(error).toBeVisible();

    await expect(field).toBeVisible();

    await field.fill("x");

    await expect(error).toBeHidden();

    // cancel and Esc: closed, nothing created
    await page.getByTestId("tab-create-cancel").click();

    await expect(field).toBeHidden();

    await open.click();

    await expect(field).toHaveValue(""); // fresh form

    // focus lands in the field when the modal reports it is open (event "toggle", a moment after the click):
    // from then Esc belongs to this modal
    await expect(field).toBeFocused();

    await page.keyboard.press("Escape");

    await expect(field).toBeHidden();

    await expect(tabs).toHaveCount(before);

    // create with the button
    await open.click();

    await field.fill("first tab");

    await submit.click();

    await expect(field).toBeHidden();

    await expect(tabs).toHaveCount(before + 1);

    await expect(page.locator(".tabs")).toContainText("first tab");

    // create with Enter
    await open.click();

    await field.fill("second tab");

    await page.keyboard.press("Enter");

    await expect(field).toBeHidden();

    await expect(tabs).toHaveCount(before + 2);

    // ---------- edit: rename
    const editField = page.getByTestId("tab-edit-label");

    await tabs.nth(before).click();

    await expect(editField).toBeVisible();

    await expect(editField).toHaveValue("first tab");

    await expect(page.getByTestId("tab-edit-modal")).toContainText("Edit tab: first tab");

    await editField.fill("renamed tab");

    await page.getByTestId("tab-edit-submit").click();

    await expect(editField).toBeHidden();

    await expect(page.locator(".tabs")).toContainText("renamed tab");

    await expect(page.locator(".tabs")).not.toContainText("first tab");

    // ---------- delete with confirmation
    const confirm = page.getByTestId("tab-edit-delete-confirm");

    await tabs.nth(before).click();

    await expect(page.getByTestId("tab-edit-delete")).toHaveCSS("color", "rgb(217, 48, 37)");

    // only the icon, no text
    await expect(page.getByTestId("tab-edit-delete")).toHaveText("");

    await expect(page.getByTestId("tab-edit-delete").locator("svg")).toBeVisible();

    await expect(page.getByTestId("tab-edit-delete")).toHaveAttribute("aria-label", "delete this tab");

    await page.getByTestId("tab-edit-delete").click();

    await expect(confirm).toBeVisible();

    await page.getByTestId("tab-edit-delete-no").click();

    await expect(confirm).toBeHidden();

    await expect(editField).toBeVisible(); // still in the modal

    await page.getByTestId("tab-edit-delete").click();

    await page.getByTestId("tab-edit-delete-yes").click();

    await expect(editField).toBeHidden();

    await expect(tabs).toHaveCount(before + 1);

    await expect(page.locator(".tabs")).not.toContainText("renamed tab");

    await expect(page.locator(".tabs")).toContainText("second tab");
  });
});
