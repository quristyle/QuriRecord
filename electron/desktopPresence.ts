import { app, BrowserWindow, ipcMain, Menu, type NativeImage } from "electron";
import { readAppSetting, writeAppSetting } from "./appSettingsStore";
import { createDockVisibilityController } from "./dockVisibility";
import {
	isLinuxAutoLaunchEnabled,
	refreshLinuxAutoLaunch,
	setLinuxAutoLaunch,
} from "./linuxAutoLaunch";
import { LINUX_X11_ON_WAYLAND_KEY, supportsLinuxX11OnWayland } from "./linuxOzonePlatform";
import { nativeT } from "./nativeI18n";

const SHOW_KEY = "qurirecord.application.showInDock";
const HIDE_RECORDING_KEY = "qurirecord.application.hideWhileRecording";
let recording = false;
let stopRequested = false;
let initialized = false;
let refreshEntryPoints: () => void = () => undefined;
let stopRecording: () => void = () => undefined;
let onRecordingOwnerLost: () => void = () => undefined;
let quitting = false;
let stopIcon: NativeImage | undefined;
let refreshDockIcon: (() => void) | undefined;
const primaryWindows = new Map<BrowserWindow, boolean>();
let dockVisibility: ReturnType<typeof createDockVisibilityController> | undefined;

function showInDock() {
	// Off unless the user turns it on: QuriRecord lives in the tray, and an
	// unset preference should not put it in the taskbar or Dock.
	return readAppSetting(SHOW_KEY) === true;
}

function hideWhileRecording() {
	return readAppSetting(HIDE_RECORDING_KEY) !== false;
}

function linuxX11OnWayland() {
	// On by default: without it the recording HUD cannot keep its place on Wayland.
	return readAppSetting(LINUX_X11_ON_WAYLAND_KEY) !== false;
}

function visible() {
	return showInDock() && !(recording && hideWhileRecording());
}

export function desktopPresenceNeedsTray() {
	return recording || !visible();
}

/** Consume recording-icon clicks, including repeated clicks while capture finalizes. */
export function stopRecordingFromDesktopIcon(): boolean {
	if (!recording) return false;
	if (!stopRequested) {
		stopRequested = true;
		stopRecording();
	}
	return true;
}

/** Only an installed app has a path worth handing to the system to start. */
function launchAtLoginSupported() {
	return (
		app.isPackaged &&
		(process.platform === "darwin" ||
			process.platform === "win32" ||
			process.platform === "linux")
	);
}

function launchAtLogin() {
	if (!launchAtLoginSupported()) return false;
	// Electron's login-item settings cover macOS and Windows; Linux reads the entry we write.
	return process.platform === "linux"
		? isLinuxAutoLaunchEnabled()
		: app.getLoginItemSettings().openAtLogin;
}

function preferences() {
	return {
		success: true,
		showInDock: showInDock(),
		hideWhileRecording: hideWhileRecording(),
		launchAtLogin: launchAtLogin(),
		launchAtLoginSupported: launchAtLoginSupported(),
		linuxX11OnWayland: linuxX11OnWayland(),
		linuxX11OnWaylandSupported: supportsLinuxX11OnWayland(process.platform, process.env),
		// The switch is read once at startup, so a change waits for the next launch.
		runningOnX11: app.commandLine.getSwitchValue("ozone-platform") === "x11",
		platform: process.platform,
	};
}

function applyWindow(win: BrowserWindow, taskbarEligible: boolean) {
	if (win.isDestroyed()) return;
	if (process.platform !== "darwin") {
		win.setSkipTaskbar(!taskbarEligible || !visible());
	}
	if (process.platform === "win32" && taskbarEligible) {
		win.setThumbarButtons(
			recording && stopIcon && !stopIcon.isEmpty()
				? [{ tooltip: nativeT("stopRecording"), icon: stopIcon, click: stopRecording }]
				: [],
		);
	}
}

function applyPresence() {
	// Create the tray before hiding the usual entry point so controls stay reachable.
	refreshEntryPoints();
	if (process.platform === "darwin" && app.dock) {
		dockVisibility ??= createDockVisibilityController(app.dock, refreshDockIcon);
		dockVisibility.setVisible(visible());
		app.dock.setMenu(
			recording
				? Menu.buildFromTemplate([
						{ label: nativeT("stopRecording"), click: stopRecording },
					])
				: Menu.buildFromTemplate([]),
		);
	}
	for (const [win, taskbarEligible] of primaryWindows) applyWindow(win, taskbarEligible);
}

/** Register only user-facing windows; capture overlays keep their own taskbar policy. */
export function registerDesktopPresenceWindow(
	win: BrowserWindow,
	taskbarEligible = true,
	controlsRecording = false,
) {
	primaryWindows.set(win, taskbarEligible);
	applyWindow(win, taskbarEligible);
	win.on("show", () => applyWindow(win, taskbarEligible));
	// Windows creates thumbnail toolbars only after the taskbar button exists.
	win.on("ready-to-show", () => applyWindow(win, taskbarEligible));
	win.once("closed", () => primaryWindows.delete(win));
	if (controlsRecording) {
		if (process.platform === "win32") {
			// Hiding the HUD removes its taskbar entry. Update the tray as it comes and goes.
			win.on("hide", refreshEntryPoints);
			win.on("show", refreshEntryPoints);
			win.once("closed", () => {
				if (!quitting) refreshEntryPoints();
			});
		}
		const restoreAfterLoss = () => {
			if (recording && !quitting) onRecordingOwnerLost();
		};
		win.once("closed", restoreAfterLoss);
		win.webContents.on("render-process-gone", restoreAfterLoss);
	}
}

export function setDesktopPresenceRecording(active: boolean) {
	if (recording !== active) stopRequested = false;
	recording = active;
	applyPresence();
}

export function initializeDesktopPresence(options: {
	refreshEntryPoints: () => void;
	stopRecording: () => void;
	onRecordingOwnerLost: () => void;
	stopIcon: NativeImage;
	refreshDockIcon?: () => void;
}) {
	if (initialized) return;
	initialized = true;
	refreshEntryPoints = options.refreshEntryPoints;
	stopRecording = options.stopRecording;
	onRecordingOwnerLost = options.onRecordingOwnerLost;
	stopIcon = options.stopIcon;
	refreshDockIcon = options.refreshDockIcon;
	// An update moves the AppImage, leaving the login entry pointing at the old one.
	if (process.platform === "linux" && launchAtLoginSupported()) refreshLinuxAutoLaunch();
	app.once("before-quit", () => {
		quitting = true;
		dockVisibility?.dispose();
	});
	ipcMain.handle("get-application-preferences", () => preferences());
	ipcMain.handle("set-application-preferences", (_event, patch: unknown) => {
		if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
			return { ...preferences(), success: false, error: "Invalid application preferences." };
		}
		const values = patch as Record<string, unknown>;
		const allowed = new Set([
			"showInDock",
			"hideWhileRecording",
			"launchAtLogin",
			"linuxX11OnWayland",
		]);
		if (
			Object.entries(values).some(
				([key, value]) => !allowed.has(key) || typeof value !== "boolean",
			)
		) {
			return { ...preferences(), success: false, error: "Invalid application preferences." };
		}
		try {
			if (typeof values.launchAtLogin === "boolean") {
				if (!launchAtLoginSupported()) {
					return {
						...preferences(),
						success: false,
						error: "Launch at login is unavailable.",
					};
				}
				if (process.platform === "linux") setLinuxAutoLaunch(values.launchAtLogin);
				else app.setLoginItemSettings({ openAtLogin: values.launchAtLogin });
			}
			if (typeof values.showInDock === "boolean")
				writeAppSetting(SHOW_KEY, values.showInDock);
			if (typeof values.hideWhileRecording === "boolean") {
				writeAppSetting(HIDE_RECORDING_KEY, values.hideWhileRecording);
			}
			if (typeof values.linuxX11OnWayland === "boolean") {
				if (!preferences().linuxX11OnWaylandSupported) {
					return {
						...preferences(),
						success: false,
						error: "This session has no XWayland to switch to.",
					};
				}
				writeAppSetting(LINUX_X11_ON_WAYLAND_KEY, values.linuxX11OnWayland);
			}
			applyPresence();
			return preferences();
		} catch (error) {
			return { ...preferences(), success: false, error: String(error) };
		}
	});
	applyPresence();
}

export function refreshDesktopPresenceLocale() {
	if (initialized) applyPresence();
}
