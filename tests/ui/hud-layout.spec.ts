import { expect, test } from "@playwright/test";
import { installDesktopBridge } from "./bridge";

test("the idle HUD is source and record only, with a round close badge on the edge", async ({
	page,
}) => {
	await installDesktopBridge(page);
	await page.goto("/?windowType=hud-overlay");
	await expect(page.locator(".separator--vertical")).toHaveCount(0);
	const controls = page.getByRole("group", { name: "Recording setup", exact: true });
	// Microphone, camera, countdown delay and Home moved to the tray context menu.
	for (const name of ["Audio settings", "Camera settings", "Countdown delay", "Home", "More"]) {
		await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
	}
	// Source and Record are the whole row; the close badge sits outside it.
	await expect(controls.getByRole("button")).toHaveCount(2);
	// The bar carries no tooltips any more.
	await expect(page.getByRole("tooltip")).toHaveCount(0);
	const source = controls.getByRole("button", { name: "Choose recording source", exact: true });
	await expect(source).toBeVisible();
	// Icon only: the name reaches assistive tech through the description instead.
	await expect(source).toHaveText("");
	await expect
		.poll(() =>
			source.evaluate((element) => ({
				width: Math.round((element as HTMLElement).offsetWidth),
				height: Math.round((element as HTMLElement).offsetHeight),
			})),
		)
		.toEqual({ width: 30, height: 30 });
	await expect
		.poll(() =>
			source
				.locator("svg")
				.first()
				.evaluate((element) => ({
					width: Math.round(element.getBoundingClientRect().width),
					height: Math.round(element.getBoundingClientRect().height),
				})),
		)
		.toEqual({ width: 18, height: 18 });
	// Hide HUD straddles the panel's top-right corner instead of sitting inside it.
	const bar = page.locator('[data-recording-state="idle"]');
	const close = page.getByRole("button", { name: "Hide HUD", exact: true });
	const barBounds = (await bar.boundingBox())!;
	const closeBounds = (await close.boundingBox())!;
	expect(closeBounds.x + closeBounds.width).toBeGreaterThan(barBounds.x + barBounds.width);
	expect(closeBounds.y).toBeLessThan(barBounds.y);
	expect(closeBounds.x).toBeLessThan(barBounds.x + barBounds.width);
	expect(closeBounds.y + closeBounds.height).toBeGreaterThan(barBounds.y);
	await expect(close).toHaveAttribute("data-hud-interactive", "true");
	// Round, not squircled: `corner-shape` has to survive alongside the radius.
	await expect(close).toHaveCSS("border-radius", "50%");
	await expect(close).toHaveCSS("corner-shape", "round");
	await page.screenshot({ path: "test-results/hud-idle.png", animations: "disabled" });
	await bar.screenshot({ path: "test-results/hud-ready-detail.png" });
});

test("recording HUD uses uniform controls and a readable timer", async ({ page }) => {
	await installDesktopBridge(page);
	await page.addInitScript(() => {
		window.electronAPI.onRecordingStateChanged = (callback) => {
			const listener = () => callback({ recording: true, sourceName: "Built-in Display" });
			window.addEventListener("test-recording-started", listener);
			return () => window.removeEventListener("test-recording-started", listener);
		};
	});
	await page.goto("/?windowType=hud-overlay");
	const setup = page.getByRole("group", { name: "Recording setup", exact: true });
	await expect(setup).toBeVisible();
	const bar = page.locator('[data-recording-state="idle"]');
	const readyBounds = await bar.boundingBox();
	await page.evaluate(() => window.dispatchEvent(new Event("test-recording-started")));
	const controls = page.getByRole("group", { name: "Recording controls" });
	await expect(controls).toBeVisible();
	await expect
		.poll(() =>
			page
				.locator('[data-recording-state="recording"]')
				.evaluate(
					(node) =>
						node
							.getAnimations({ subtree: true })
							.filter((animation) => animation.playState === "running").length,
				),
		)
		.toBe(0);
	await expect(controls.getByRole("timer")).toContainText("0:00");
	await expect(controls.getByRole("button", { name: "Home", exact: true })).toHaveCount(0);
	await expect(controls.getByText("REC", { exact: true })).toHaveCount(0);
	expect(
		(await page.locator('[data-recording-state="recording"]').boundingBox())!.width,
	).toBeLessThan(readyBounds!.width);
	const sizes = await controls
		.getByRole("button")
		.filter({ hasNot: page.getByRole("timer") })
		.evaluateAll((buttons) =>
			buttons.map((button) => {
				return [(button as HTMLElement).offsetWidth, (button as HTMLElement).offsetHeight];
			}),
		);
	for (const size of sizes) expect(size).toEqual([30, 30]);
	await page.screenshot({ path: "test-results/hud-recording.png" });
	await page
		.locator('[data-recording-state="recording"]')
		.screenshot({ path: "test-results/hud-recording-detail.png" });
});

test("New recording mode starts the webcam with an editor still open and releases it on Home", async ({
	page,
}) => {
	await installDesktopBridge(page);
	await page.addInitScript(() => {
		window.electronAPI.getEditorMode = async () => true;
		window.electronAPI.getMediaPermissionStatus = async () => ({
			success: true,
			microphone: "granted",
			camera: "granted",
		});
		window.electronAPI.onEditorModeChanged = (callback) => {
			const listener = (event: Event) => callback((event as CustomEvent<boolean>).detail);
			window.addEventListener("test-editor-mode", listener);
			return () => window.removeEventListener("test-editor-mode", listener);
		};
		window.electronAPI.getRecordingPreferences = async () => ({
			success: true,
			microphoneEnabled: false,
			webcamEnabled: true,
			systemAudioEnabled: false,
		});
		navigator.mediaDevices.getUserMedia = async () => {
			const canvas = document.createElement("canvas");
			canvas.width = 320;
			canvas.height = 320;
			const context = canvas.getContext("2d")!;
			context.fillStyle = "#2874ff";
			context.fillRect(0, 0, 320, 320);
			const stream = canvas.captureStream(24);
			setInterval(() => context.fillRect(0, 0, 320, 320), 100);
			return stream;
		};
		navigator.mediaDevices.enumerateDevices = async () => [];
	});
	await page.goto("/?windowType=hud-overlay");
	const preview = page.locator("video").first();
	await expect(preview).toBeVisible();
	await expect
		.poll(() => preview.evaluate((video: HTMLVideoElement) => video.srcObject === null))
		.toBe(true);
	await page.evaluate(() =>
		window.dispatchEvent(new CustomEvent("test-editor-mode", { detail: false })),
	);
	await expect
		.poll(() =>
			preview.evaluate(
				(video: HTMLVideoElement) =>
					!!video.srcObject && !video.paused && video.videoWidth === 320,
			),
		)
		.toBe(true);
	await page.evaluate(() =>
		window.dispatchEvent(new CustomEvent("test-editor-mode", { detail: true })),
	);
	await expect
		.poll(() => preview.evaluate((video: HTMLVideoElement) => video.srcObject === null))
		.toBe(true);
});

test("floating webcam preview ignores a legacy saved resize preference", async ({ page }) => {
	await installDesktopBridge(page);
	await page.addInitScript(() => {
		window.electronAPI.getMediaPermissionStatus = async () => ({
			success: true,
			microphone: "granted",
			camera: "granted",
		});
		localStorage.setItem(
			"qurirecord.webcam-preview-size",
			JSON.stringify({ width: 480, height: 320 }),
		);
		window.electronAPI.getRecordingPreferences = async () => ({
			success: true,
			microphoneEnabled: false,
			webcamEnabled: true,
			systemAudioEnabled: false,
		});
	});
	await page.goto("/?windowType=hud-overlay");
	const preview = page.locator("[data-floating-webcam-preview]");
	await expect(preview).toBeVisible();
	const bounds = (await preview.boundingBox())!;
	expect([bounds.width, bounds.height]).toEqual([230, 230]);
	await expect(preview.locator("[data-resize-handle]")).toHaveCount(0);
	await expect(preview.locator("video")).toHaveCSS(
		"clip-path",
		/^circle\(50%(?: at 50% 50%)?\)$/,
	);
});
