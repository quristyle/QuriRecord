import { expect, type Page, test } from "@playwright/test";
import { installDesktopBridge, installDesktopBridgeOverrides } from "./bridge";

async function openSettings(page: Page) {
	await page.getByRole("button", { name: "Settings", exact: true }).click();
	return page.getByRole("dialog", { name: "Settings", exact: true });
}

test("Editor Settings opens General with wireframe previews and preserves the theme", async ({
	page,
}) => {
	await installDesktopBridge(page);
	await page.goto("/?windowType=editor");
	const settings = await openSettings(page);
	// General is a grouping row: it opens on its first leaf rather than owning a pane.
	await expect(settings.getByRole("treeitem", { name: "General", exact: true })).toHaveAttribute(
		"aria-expanded",
		"true",
	);
	await expect(
		settings.getByRole("treeitem", { name: "Appearance", exact: true }),
	).toHaveAttribute("aria-selected", "true");
	await expect(settings.getByRole("treeitem")).toHaveText([
		"General",
		"Appearance",
		"Application",
		"Storage",
		"Recording",
		"Motion",
		"Shortcuts",
	]);
	await expect(settings.getByRole("radio")).toHaveCount(3);
	await settings.getByText("Dark", { exact: true }).click();
	await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
	await settings.screenshot({
		path: "test-results/app-appearance-dark.png",
		animations: "disabled",
	});
	await page.keyboard.press("Escape");
	await openSettings(page);
	await expect(
		settings.getByRole("treeitem", { name: "Appearance", exact: true }),
	).toHaveAttribute("aria-selected", "true");
	await expect(settings.getByRole("radiogroup", { name: "Appearance" })).toBeVisible();
	await page.setViewportSize({ width: 420, height: 800 });
	await settings.getByRole("treeitem", { name: "Appearance", exact: true }).click();
	await expect(settings.getByRole("radio", { name: "Dark", exact: true })).toBeChecked();
	const panel = settings.locator(".dashboard-settings-tab-panel");
	expect(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
	await settings.screenshot({
		path: "test-results/app-appearance-narrow.png",
		animations: "disabled",
	});
});

test("Storage shows both locations, opens each folder and explains future-only changes", async ({
	page,
}) => {
	await installDesktopBridge(page);
	await installDesktopBridgeOverrides(page, () => {
		window.electronAPI.openRecordingsFolder = async () => {
			document.documentElement.dataset.openedFolder = "recordings";
			return { success: true };
		};
		window.electronAPI.openProjectsDirectory = async () => {
			document.documentElement.dataset.openedFolder = "projects";
			return { success: true, path: "/projects" };
		};
	});
	await page.goto("/?windowType=editor");
	const settings = await openSettings(page);
	await settings.getByRole("treeitem", { name: "Storage", exact: true }).click();
	await expect(settings.getByText("/recordings", { exact: true })).toBeVisible();
	await expect(settings.getByText("/projects", { exact: true })).toBeVisible();
	await settings.getByRole("button", { name: "Open folder", exact: true }).nth(0).click();
	await expect(page.locator("html")).toHaveAttribute("data-opened-folder", "recordings");
	await settings.getByRole("button", { name: "Open folder", exact: true }).nth(1).click();
	await expect(page.locator("html")).toHaveAttribute("data-opened-folder", "projects");
	await settings.getByRole("button", { name: "Change folder", exact: true }).click();
	await expect(settings.getByText("/new-recordings", { exact: true })).toBeVisible();
	await expect(
		settings.getByRole("status").filter({ hasText: "Existing recordings have not been moved" }),
	).toBeVisible();
	await settings.screenshot({ path: "test-results/app-storage.png", animations: "disabled" });
});

test("Motion represents custom settings truthfully before applying a preset", async ({ page }) => {
	await installDesktopBridge(page);
	await page.goto("/?windowType=editor");
	await page.getByRole("radio", { name: "Cursor", exact: true }).click();
	const size = page.getByRole("slider", { name: "Cursor Size", exact: true });
	await size.focus();
	await size.press("Home");
	await size.press("ArrowRight");
	const settings = await openSettings(page);
	await settings.getByRole("treeitem", { name: "Motion", exact: true }).click();
	await expect(
		settings.getByText("Custom · Your settings differ from these presets.", { exact: true }),
	).toBeVisible();
	const focused = settings.getByRole("radio", { name: /^Focused/ });
	await expect(focused).not.toBeChecked();
	await settings.getByText("Focused", { exact: true }).click();
	await expect(focused).toBeChecked();
	await expect(
		settings.getByText("Custom · Your settings differ from these presets.", { exact: true }),
	).toHaveCount(0);
	await settings.screenshot({ path: "test-results/app-motion.png", animations: "disabled" });
});
