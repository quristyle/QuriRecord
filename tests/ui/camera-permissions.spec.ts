import { expect, test } from "@playwright/test";
import {
	installDesktopBridge,
	installDesktopBridgeOverrides,
	sendCaptureDeviceCommand,
} from "./bridge";

test("turning the camera on requests access once instead of prompting from the HUD", async ({
	page,
}) => {
	await installDesktopBridge(page);
	await installDesktopBridgeOverrides(page, () => {
		let granted = false;
		window.electronAPI.getRecordingPreferences = async () => ({
			success: true,
			webcamEnabled: true,
			microphoneEnabled: false,
			systemAudioEnabled: false,
		});
		window.electronAPI.getEditorMode = async () => false;
		window.electronAPI.getMediaPermissionStatus = async () => {
			document.documentElement.dataset.cameraChecked = "true";
			return { success: true, microphone: "granted", camera: granted ? "granted" : "not-determined" };
		};
		window.electronAPI.requestMediaPermission = async (device) => {
			document.documentElement.dataset.cameraPermissionRequests = String(
				Number(document.documentElement.dataset.cameraPermissionRequests ?? 0) + 1,
			);
			await new Promise<void>((resolve) => {
				window.addEventListener("test-grant-camera", () => resolve(), { once: true });
			});
			granted = device === "camera";
			return { success: true, granted };
		};
		navigator.mediaDevices.getUserMedia = async () => {
			document.documentElement.dataset.cameraOpened = "true";
			return document.createElement("canvas").captureStream();
		};
	});
	await page.goto("/?windowType=hud-overlay");
	const html = page.locator("html");
	await expect(html).toHaveAttribute("data-camera-checked", "true");
	await expect(html).not.toHaveAttribute("data-camera-opened");
	await expect(html).not.toHaveAttribute("data-camera-permission-requests");
	// A camera restored from saved preferences never prompts on its own. Turning
	// it on from the tray is the explicit opt-in that may, and only once.
	await sendCaptureDeviceCommand(page, { kind: "camera", enabled: true });
	await expect(html).toHaveAttribute("data-camera-permission-requests", "1");
	await sendCaptureDeviceCommand(page, { kind: "camera", enabled: false });
	await sendCaptureDeviceCommand(page, { kind: "camera", enabled: true });
	await expect(html).toHaveAttribute("data-camera-permission-requests", "1");
	await page.evaluate(() => window.dispatchEvent(new Event("test-grant-camera")));
	await expect(html).toHaveAttribute("data-camera-opened", "true");
	await expect(html).toHaveAttribute("data-camera-permission-requests", "1");
});

test("editor mode never opens the camera and releases an active recorder preview", async ({
	page,
}) => {
	await installDesktopBridge(page);
	await installDesktopBridgeOverrides(page, () => {
		window.electronAPI.getMediaPermissionStatus = async () => ({
			success: true, microphone: "granted", camera: "granted",
		});
		let visible: ((value: boolean) => void) | undefined;
		window.electronAPI.getRecordingPreferences = async () => ({
			success: true,
			webcamEnabled: true,
			microphoneEnabled: false,
			systemAudioEnabled: false,
		});
		window.electronAPI.getEditorMode = async () => true;
		window.electronAPI.onEditorModeChanged = (callback) => {
			visible = callback;
			return () => {
				visible = undefined;
			};
		};
		window.addEventListener("test-leave-editor", () => visible?.(false));
		window.addEventListener("test-enter-editor", () => visible?.(true));
		let requests = 0;
		Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
			value: async () => {
				document.documentElement.dataset.cameraRequests = String(++requests);
				const canvas = document.createElement("canvas");
				const stream = canvas.captureStream();
				for (const track of stream.getTracks()) {
					const stop = track.stop.bind(track);
					track.stop = () => {
						document.documentElement.dataset.cameraStopped = "true";
						stop();
					};
				}
				return stream;
			},
		});
	});
	await page.goto("/?windowType=hud-overlay");
	await expect(page.getByRole("group", { name: "Recording setup", exact: true })).toBeVisible();
	expect(await page.locator("html").getAttribute("data-camera-requests")).toBeNull();
	await page.evaluate(() => window.dispatchEvent(new Event("test-leave-editor")));
	await expect(page.locator("html")).toHaveAttribute("data-camera-requests", "1");
	// The floating HUD preview is circular; editor mode still controls camera ownership.
	await expect(page.locator("[data-floating-webcam-preview] video")).toHaveCSS(
		"clip-path",
		/^circle\(50%(?: at 50% 50%)?\)$/,
	);
	await page.evaluate(() => window.dispatchEvent(new Event("test-enter-editor")));
	await expect(page.locator("html")).toHaveAttribute("data-camera-stopped", "true");
	await page.evaluate(() => navigator.mediaDevices.dispatchEvent(new Event("devicechange")));
	await expect(page.locator("html")).toHaveAttribute("data-camera-requests", "1");
});
