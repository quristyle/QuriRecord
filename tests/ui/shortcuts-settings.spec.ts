import { expect, test } from "@playwright/test";
import { installDesktopBridge, installDesktopBridgeOverrides } from "./bridge";
import { resumeEditorFromHome } from "./home-navigation";

test("Shortcuts has its own settings section with inline editing, save and reset", async ({
	page,
}, testInfo) => {
	test.setTimeout(120000);
	await installDesktopBridge(page);
	await installDesktopBridgeOverrides(page, () => {
		window.electronAPI.getShortcuts = async () => null;
		window.electronAPI.saveShortcuts = async (value) => {
			document.documentElement.dataset.savedShortcuts = JSON.stringify(value);
			return { success: true };
		};
	});
	await page.goto("/?windowType=editor");
	await page.getByRole("button", { name: "Home", exact: true }).click();
	const dashboard = page.getByRole("dialog", { name: "Projects dashboard", exact: true });
	await expect(dashboard).toBeVisible({ timeout: 60000 });
	await dashboard.getByRole("button", { name: "Settings", exact: true }).click();
	await expect(
		dashboard.getByRole("treeitem", { name: "Appearance", exact: true }),
	).toHaveAttribute("aria-selected", "true");
	await expect(
		dashboard.getByRole("button", { name: "Edit shortcuts", exact: true }),
	).toHaveCount(0);
	// Shortcuts is a parent of two leaves and opens on the configurable list.
	await dashboard.getByRole("treeitem", { name: "Shortcuts", exact: true }).click();
	const panel = dashboard.getByRole("region", {
		name: "Shortcuts \u00b7 Configurable settings",
		exact: true,
	});
	await expect(panel.getByText("Configurable", { exact: true })).toBeVisible();
	await expect(panel.getByText("Fixed", { exact: true })).toHaveCount(0);
	await expect(dashboard.getByRole("treeitem", { name: "Fixed", exact: true })).toHaveAttribute(
		"aria-selected",
		"false",
	);
	await expect(page.getByRole("dialog", { name: "Keyboard Shortcuts", exact: true })).toHaveCount(
		0,
	);
	const split = () => panel.getByRole("button", { name: /^Change Split Clip shortcut/ });
	await expect(split()).toHaveText("⌘ + B");
	await split().click();
	await page.keyboard.press("Meta+k");
	await expect(split()).toHaveText("⌘ + K");
	await expect(
		panel.getByText(
			"Click a shortcut then press the new key combination. Press Esc to cancel.",
			{ exact: true },
		),
	).toBeInViewport();
	await panel.evaluate((element) => {
		element.scrollTop = element.scrollHeight;
	});
	await expect(panel.getByRole("button", { name: "Save", exact: true })).toBeInViewport({
		ratio: 1,
	});
	await expect(panel.getByRole("button", { name: "Cancel", exact: true })).toBeInViewport({
		ratio: 1,
	});
	await panel.getByRole("button", { name: "Save", exact: true }).click();
	await expect
		.poll(() => page.locator("html").getAttribute("data-saved-shortcuts"))
		.toContain('"splitClip":{"key":"k","ctrl":true}');
	await expect(
		dashboard.getByRole("treeitem", { name: "Configurable", exact: true }),
	).toHaveAttribute("aria-selected", "true");
	await panel.getByRole("button", { name: "Reset to defaults", exact: true }).click();
	await expect(split()).toHaveText("⌘ + B");
	await panel.getByRole("button", { name: "Save", exact: true }).click();
	await split().click();
	await dashboard.getByRole("treeitem", { name: "General", exact: true }).click();
	// A hidden shortcut editor must not capture typing in another category.
	await page.keyboard.press("x");
	await dashboard.getByRole("treeitem", { name: "Shortcuts", exact: true }).click();
	await expect(split()).toHaveText("⌘ + B");
	for (const width of [1440, 760]) {
		await page.setViewportSize({ width, height: 900 });
		await expect
			.poll(() => panel.evaluate((node) => node.scrollWidth - node.clientWidth), {
				message: `Shortcuts panel overflow at ${width}px`,
			})
			.toBeLessThanOrEqual(0);
	}
	await page.setViewportSize({ width: 1440, height: 1000 });
	await resumeEditorFromHome(page);
	await page.getByRole("button", { name: "Settings", exact: true }).click();
	const settings = page.getByRole("dialog", { name: "Settings", exact: true });
	await settings.getByRole("treeitem", { name: "Shortcuts", exact: true }).click();
	const settingsPanel = settings.locator(".dashboard-settings-tab-panel");
	await expect(settingsPanel.getByText("Configurable", { exact: true })).toBeVisible();
	for (const width of [420, 320]) {
		await page.setViewportSize({ width, height: 900 });
		await expect
			.poll(() => settingsPanel.evaluate((node) => node.scrollWidth - node.clientWidth), {
				message: `Shortcuts dialog overflow at ${width}px`,
			})
			.toBeLessThanOrEqual(0);
	}
	await page.setViewportSize({ width: 1440, height: 1000 });
	await settings.screenshot({
		path: testInfo.outputPath("shortcuts-settings.png"),
		animations: "disabled",
	});
});
