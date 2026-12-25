import { expect, test } from "@playwright/test";
import { installDesktopBridge } from "./bridge";

test("countdown can be cancelled from its HeroUI button", async ({ page }) => {
	await installDesktopBridge(page);
	await page.goto("/?windowType=countdown");
	await expect(page.getByText("3", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(page.locator("html")).toHaveAttribute("data-countdown-cancelled", "true");
});

test("editor inspector and playback controls fit a smaller desktop", async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await installDesktopBridge(page);
	await page.goto("/?windowType=editor");
	await expect(page.getByRole("slider", { name: "Blur", exact: true })).toBeVisible();
	await expect(
		page.getByRole("button", { name: "Save to device", exact: true }),
	).toBeInViewport();
	await expect(page.getByRole("button", { name: "Play", exact: true })).toBeInViewport();
	await page.getByRole("button", { name: "Settings", exact: true }).click();
	const settings = page.getByRole("dialog", { name: "Settings", exact: true });
	await settings.getByRole("treeitem", { name: "Motion", exact: true }).click();
	await expect(settings.getByRole("radiogroup", { name: "Presets", exact: true })).toBeVisible();
	await settings.getByText("Cinematic", { exact: true }).click();
	await expect(settings.getByRole("radio", { name: /^Cinematic/ })).toBeChecked();
	await expect
		.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
		.toBe(true);
	await page.screenshot({ path: "test-results/editor-compact.png", animations: "disabled" });
});
