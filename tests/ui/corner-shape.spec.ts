import { expect, test } from "@playwright/test";
import { installDesktopBridge } from "./bridge";

test("the editor chrome draws square corners", async ({ page }) => {
	await installDesktopBridge(page);
	await page.goto("/?windowType=editor");
	const addLayer = page.getByRole("button", { name: "Add", exact: true });
	await addLayer.hover();
	await expect(addLayer).toHaveCSS("border-top-left-radius", "0px");

	const padding = page.getByRole("slider", { name: "Padding", exact: true });
	const thumb = padding.locator(
		'xpath=ancestor::*[contains(concat(" ", @class, " "), " slider__thumb ")]',
	);
	await expect(thumb).toBeVisible();
	// The thumb is the exception: a slider thumb is a grab point, and grab points
	// are round here, like the playhead handle and the selection dots. It is a
	// circle rather than a pill, so the cap is square before it is rounded.
	const cap = await thumb.evaluate((element) => {
		const style = getComputedStyle(element, "::after");
		return { radius: style.borderTopLeftRadius, width: style.width, height: style.height };
	});
	expect(parseFloat(cap.height)).toBeGreaterThan(0);
	expect(cap.width).toBe(cap.height);
	expect(parseFloat(cap.radius)).toBeGreaterThan(0);
	// The rail it slides along is not a grab point, so it stays square.
	await expect(
		padding.locator(
			'xpath=ancestor::*[contains(concat(" ", @class, " "), " settings-slider-track ")]',
		),
	).toHaveCSS("border-top-left-radius", "0px");
});

test("Settings keeps square corners down to its switches", async ({ page }) => {
	await page.setViewportSize({ width: 1000, height: 640 });
	await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
	await installDesktopBridge(page);
	await page.goto("/?windowType=editor");
	await page.getByRole("button", { name: "Settings", exact: true }).click();
	const settings = page.getByRole("dialog", { name: "Settings", exact: true });
	await expect(settings).toHaveCSS("border-top-left-radius", "0px");
	// The switches are the exception inside it: a pill track with a round knob.
	await expect(settings.locator(".switch__control:visible").first()).not.toHaveCSS(
		"border-top-left-radius",
		"0px",
	);
	await settings.screenshot({ path: test.info().outputPath("compact-settings.png") });
});

// Grab points and toggles are the sanctioned exceptions to the square-corner
// language: a round point reads as something to drag, and a switch reads as a
// switch. Everything else in the chrome stays square. CSS modules hash the
// playhead's class names, hence the substring matches.
const ROUND_BY_DESIGN = [
	".switch__control",
	".switch__thumb",
	".editor-timeline-zoom-thumb",
	".color-slider__thumb",
	".color-area__thumb",
	".app-settings-dialog .modal__close-trigger",
	'[class*="playhead"] [class*="cap"]',
	'[class*="ghost"] [class*="ghostHead"]',
].join(",");

test("only the video's own geometry and the round grab points round their corners", async ({
	page,
}) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await installDesktopBridge(page);
	await page.goto("/?windowType=editor");
	await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
	// The editor writes the webcam mask, caption bubbles and background corners as
	// inline styles, which is what keeps them out of this sweep and in the export.
	expect(
		await page.evaluate(
			(roundByDesign) =>
				[...document.querySelectorAll("*")]
					.filter(
						(element) =>
							!(element as HTMLElement).style.borderRadius &&
							getComputedStyle(element).borderTopLeftRadius !== "0px" &&
							!element.matches(roundByDesign),
					)
					.map((element) =>
						`${element.tagName.toLowerCase()}.${
							element.getAttribute("class") ?? ""
						}`.slice(0, 120),
					),
			ROUND_BY_DESIGN,
		),
	).toEqual([]);
});

test("the timeline zoom thumb and the switches are round", async ({ page }) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await installDesktopBridge(page);
	await page.goto("/?windowType=editor");
	const zoomThumb = page.locator(".editor-timeline-zoom-thumb");
	await expect(zoomThumb).toBeVisible();
	const dot = (await zoomThumb.boundingBox())!;
	expect(dot.width).toBe(dot.height);
	// Percentages survive into the computed value, so this is the authored radius.
	await expect(zoomThumb).toHaveCSS("border-top-left-radius", "50%");
	// The slider that owns the pointer handlers keeps the dot easy to catch.
	const rail = (await page.locator(".editor-timeline-zoom-slider").boundingBox())!;
	expect(rail.height).toBeGreaterThanOrEqual(24);

	await page.getByRole("button", { name: "Settings", exact: true }).click();
	const settings = page.getByRole("dialog", { name: "Settings", exact: true });
	const track = settings.locator(".switch__control:visible").first();
	await expect(track).toBeVisible();
	// A stadium, not an ellipse: a length the box clamps, not 50%.
	await expect(track).toHaveCSS("border-top-left-radius", "9999px");
	const trackBox = (await track.boundingBox())!;
	expect(trackBox.width).toBeGreaterThan(trackBox.height);
	const knob = (await track.locator(".switch__thumb").boundingBox())!;
	expect(knob.width).toBe(knob.height);

	// The close badge overhangs the dialog's top-right corner and stays reachable.
	const close = settings.locator(".modal__close-trigger");
	const badge = (await close.boundingBox())!;
	const dialog = (await settings.boundingBox())!;
	expect(badge.width).toBe(badge.height);
	await expect(close).toHaveCSS("border-top-left-radius", "50%");
	expect(badge.x + badge.width).toBeGreaterThan(dialog.x + dialog.width);
	expect(badge.y).toBeLessThan(dialog.y);
	expect(
		await close.evaluate((element) => {
			const style = getComputedStyle(element, "::before");
			return [parseFloat(style.width), parseFloat(style.height)];
		}),
	).toEqual([28, 28]);
});
