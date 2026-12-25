import { expect, type Locator, type Page } from "@playwright/test";

/** The Home window dialog, whichever window opened it. */
export function homeDashboard(page: Page) {
	return page.getByRole("dialog", { name: "Projects dashboard", exact: true });
}

/** Opens Home from the editor when it is not already the visible window. */
export async function openHome(page: Page) {
	const home = homeDashboard(page);
	if (!(await home.isVisible()))
		await page.getByRole("button", { name: "Home", exact: true }).click();
	await expect(home).toBeVisible();
	return home;
}

/**
 * Settings opens from the gear button in the Home window header and renders as
 * the tabbed Dashboard settings section inside the same dialog.
 */
export async function openHomeSettings(page: Page, home?: Locator) {
	const dashboard = home ?? (await openHome(page));
	await dashboard.getByRole("button", { name: "Settings", exact: true }).click();
	await expect(dashboard.getByRole("treeitem", { name: "General", exact: true })).toBeVisible();
	return dashboard;
}

export async function resumeEditorFromHome(page: Page) {
	const home = homeDashboard(page);
	await home.getByRole("button", { name: /^Resume / }).click();
	await home.waitFor({ state: "hidden" });
}
