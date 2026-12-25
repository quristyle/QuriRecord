import { expect, test } from "@playwright/test";
import { installDesktopBridge } from "./bridge";

test("Settings keeps every category reachable from one rail across window sizes", async ({
	page,
}) => {
	await installDesktopBridge(page);
	await page.goto("/?windowType=editor");
	await page.getByRole("button", { name: "Settings", exact: true }).click();
	const settings = page.getByRole("dialog", { name: "Settings", exact: true });
	const navigation = settings.locator(".dashboard-settings-navigation");
	const general = navigation.getByRole("treeitem", { name: "General", exact: true });
	// Shortcuts is the last category, so it is the first to be clipped as the rail narrows.
	const last = navigation.getByRole("treeitem", { name: "Shortcuts", exact: true });
	await expect(general).toHaveAttribute("aria-expanded", "true");
	await expect(last).toBeVisible();
	await settings.screenshot({ path: test.info().outputPath("settings-sidebar.png") });
	await page.emulateMedia({ colorScheme: "dark" });
	await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
	await settings.screenshot({ path: test.info().outputPath("settings-sidebar-dark.png") });
	await page.setViewportSize({ width: 760, height: 720 });
	await expect(last).toBeVisible();
	await general.scrollIntoViewIfNeeded();
	await expect(general).toBeVisible();
	await settings.screenshot({ path: test.info().outputPath("settings-sidebar-narrow.png") });
	// A parent carries no pane of its own, so opening it lands on its first leaf.
	await last.click();
	await expect(last).toHaveAttribute("aria-expanded", "true");
	await expect(general).toHaveAttribute("aria-expanded", "false");
	const configurable = navigation.getByRole("treeitem", { name: "Configurable", exact: true });
	await expect(configurable).toHaveAttribute("aria-selected", "true");
	await expect(
		settings.getByRole("region", { name: "Shortcuts · Configurable settings", exact: true }),
	).toBeVisible();
	await page.setViewportSize({ width: 600, height: 720 });
	await expect(last).toBeInViewport();
	await page.setViewportSize({ width: 1440, height: 1000 });
	await expect(last).toBeVisible();
});
