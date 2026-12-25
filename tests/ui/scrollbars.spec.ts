import { expect, test } from "@playwright/test";
import { installDesktopBridge } from "./bridge";

for (const theme of ["light", "dark"]) {
	test(`scrollable surfaces hide their scrollbar in ${theme} mode`, async ({ page }) => {
		await installDesktopBridge(page);
		await page.addInitScript((theme) => localStorage.setItem("qurirecord.theme", theme), theme);
		await page.setViewportSize({ width: 1000, height: 700 });
		await page.goto("/?windowType=editor");
		// The editor's custom scrollbar utility must follow the app policy: no
		// persistent track and no reserved gutter.
		const inspector = page.locator(".custom-scrollbar").filter({ visible: true }).first();
		await expect(inspector).toBeVisible({ timeout: 20000 });
		await expect(inspector).toHaveCSS("scrollbar-width", "none");
		await expect(inspector).toHaveCSS("scrollbar-gutter", "auto");

		// Settings scrolls its panel under the same policy and still responds to the wheel.
		await page.getByRole("button", { name: "Settings", exact: true }).click();
		const settings = page.getByRole("dialog", { name: "Settings", exact: true });
		await expect(settings).not.toHaveAttribute("data-entering");
		await settings.getByRole("treeitem", { name: "Shortcuts", exact: true }).click();
		const panel = settings.locator(".dashboard-settings-tab-panel");
		await expect(panel).toHaveCSS("scrollbar-width", "none");
		await expect(panel).toHaveCSS("scrollbar-gutter", "auto");
		expect(await panel.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
		await panel.hover();
		await page.mouse.wheel(0, 500);
		await expect.poll(() => panel.evaluate((el) => el.scrollTop)).toBeGreaterThan(100);
		await settings.screenshot({ path: test.info().outputPath(`settings-${theme}.png`) });
	});
}
