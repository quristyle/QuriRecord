import { expect, test } from "@playwright/test";
import { installDesktopBridge } from "./bridge";

test("editor sections open at the top after scrolling another section", async ({ page }) => {
	await page.setViewportSize({ width: 1200, height: 720 });
	await installDesktopBridge(page);
	await page.goto("/?windowType=editor");
	const scroller = page.locator(".settings-panel > .custom-scrollbar").filter({ visible: true });
	// The center hits the wallpaper gallery, which intentionally contains its own wheel scrolling.
	await scroller.hover({ position: { x: 8, y: 80 } });
	await page.mouse.wheel(0, 450);
	await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(50);
	await page.getByRole("radio", { name: "Cursor", exact: true }).click();
	await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBe(0);
	await expect(page.getByText("Cursor Size", { exact: true })).toBeInViewport();
	await page.getByRole("radio", { name: "Scene", exact: true }).click();
	await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBe(0);
	await expect(page.getByRole("button", { name: "Add wallpaper", exact: true })).toBeInViewport();
	// The center hits the wallpaper gallery, which intentionally contains its own wheel scrolling.
	await scroller.hover({ position: { x: 8, y: 80 } });
	await page.mouse.wheel(0, 10000);
	await expect(page.getByText("Remove background", { exact: true })).toBeInViewport();
	await page.screenshot({ path: test.info().outputPath("editor-scrolled.png") });
});

for (const width of [1200, 420]) {
	test(`settings leaves fit the pane and reset on category change at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 720 });
		await installDesktopBridge(page);
		await page.goto("/?windowType=editor");
		await page.getByRole("button", { name: "Settings", exact: true }).click();
		const settings = page.getByRole("dialog", { name: "Settings", exact: true });
		await expect(settings).not.toHaveAttribute("data-entering");
		const panel = settings.locator(".dashboard-settings-tab-panel");
		const heading = settings.getByRole("heading", { name: "Settings", exact: true });
		const navigation = settings.getByRole("tree", { name: "Settings sections", exact: true });
		const headingBounds = await heading.boundingBox();
		const navigationBounds = await navigation.boundingBox();
		// Splitting General is what keeps these leaves inside the pane.
		for (const leaf of ["Appearance", "Application", "Storage", "Recording", "Motion"]) {
			await settings.getByRole("treeitem", { name: leaf, exact: true }).click();
			expect(
				await panel.evaluate((element) => element.scrollHeight - element.clientHeight),
				`${leaf} overflow`,
			).toBeLessThanOrEqual(1);
		}
		// The configurable bindings are one list of nine rows plus its action bar;
		// nothing smaller than the list would still be a usable editor.
		await settings.getByRole("treeitem", { name: "Shortcuts", exact: true }).click();
		await panel.hover();
		await page.mouse.wheel(0, 10000);
		await expect
			.poll(() =>
				panel.evaluate(
					(element) =>
						element.scrollTop >= element.scrollHeight - element.clientHeight - 1,
				),
			)
			.toBe(true);
		expect(await heading.boundingBox()).toEqual(headingBounds);
		expect(await navigation.boundingBox()).toEqual(navigationBounds);
		await settings.screenshot({ path: test.info().outputPath("shortcuts-scrolled.png") });
		await expect(settings.getByRole("button", { name: "Save", exact: true })).toBeVisible();
		await settings.getByRole("treeitem", { name: "Fixed", exact: true }).click();
		await expect.poll(() => panel.evaluate((element) => element.scrollTop)).toBe(0);
		await settings.getByRole("treeitem", { name: "Appearance", exact: true }).click();
		await expect.poll(() => panel.evaluate((element) => element.scrollTop)).toBe(0);
		await expect(
			settings.getByRole("radiogroup", { name: "Appearance", exact: true }),
		).toBeInViewport();
	});
}

test("the settings rail walks its two levels with the arrow keys", async ({ page }) => {
	await page.setViewportSize({ width: 1200, height: 720 });
	await installDesktopBridge(page);
	await page.goto("/?windowType=editor");
	await page.getByRole("button", { name: "Settings", exact: true }).click();
	const settings = page.getByRole("dialog", { name: "Settings", exact: true });
	const item = (name: string) => settings.getByRole("treeitem", { name, exact: true });
	await item("Appearance").focus();
	await page.keyboard.press("ArrowDown");
	await expect(item("Application")).toBeFocused();
	await expect(item("Application")).toHaveAttribute("aria-selected", "true");
	await page.keyboard.press("ArrowLeft");
	await expect(item("General")).toBeFocused();
	await page.keyboard.press("ArrowRight");
	await expect(item("Appearance")).toBeFocused();
	await page.keyboard.press("End");
	await expect(item("Shortcuts")).toBeFocused();
	await expect(item("Configurable")).toHaveAttribute("aria-selected", "true");
	await page.keyboard.press("Home");
	await expect(item("General")).toBeFocused();
	await expect(item("Appearance")).toHaveAttribute("aria-selected", "true");
});
