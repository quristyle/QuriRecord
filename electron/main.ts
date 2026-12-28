import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
	app,
	BrowserWindow,
	desktopCapturer,
	dialog,
	webContents as electronWebContents,
	ipcMain,
	Menu,
	nativeImage,
	screen,
	session,
	shell,
	systemPreferences,
	Tray,
} from "electron";
import { activateFromDesktopIcon } from "./appActivation";
import { createAppLinkRelay, findActivationLink, shouldForwardPlainLaunch } from "./appLinkRelay";
import { initializeInstanceSession, RECORDINGS_DIR, usesPrimaryInstanceSession } from "./appPaths";
import { appProtocol } from "./appProtocol";
import { readAppSetting, writeAppSetting } from "./appSettingsStore";
import { initializeAppUpdater } from "./appUpdater";
import { disposeRecordShortcut, initializeRecordShortcut } from "./recordShortcut";
import { showCursor } from "./cursorHider";
import {
	desktopPresenceNeedsTray,
	initializeDesktopPresence,
	refreshDesktopPresenceLocale,
	setDesktopPresenceRecording,
	stopRecordingFromDesktopIcon,
} from "./desktopPresence";
import {
	captureEditorMenuTarget,
	createEditorCommandMenus,
	type ProjectMenuAction,
	withHiddenDockEditorMenus,
} from "./editorCommandMenu";
import { getGpuBlocklistOverrideSwitches, getGpuSwitches } from "./gpuSwitches";
import { isLinuxWaylandPointerCaptureAvailable } from "./ipc/cursor/linuxWaylandPointer";
import {
	cleanupAllExportStreams,
	cleanupNativeVideoExportSessions,
	getSelectedSourceId,
	killLinuxPortalCaptureProcess,
	killWindowsCaptureProcess,
	registerIpcHandlers,
} from "./ipc/handlers";
import { prewarmMonitorHandles } from "./ipc/monitorResolver";
import { pruneOrphanProjectThumbnails } from "./ipc/project/manager";
import { recordingFocus } from "./ipc/recording/focus";
import { clearRecordingTrashUndo } from "./ipc/recording/library";
import { setRecordingZoomShortcutActive } from "./ipc/recording/zoomShortcut";
import {
	drainAppProcessDiagnostics,
	installAppProcessDiagnostics,
} from "./ipc/register/exportDiagnostics";
import {
	confirmPortalDisplay,
	isLikelyLinuxWaylandSession,
	resolveDisplayMediaSource,
} from "./ipc/register/sourceMapping";
import { beginPortalPicker } from "./ipc/state";
import {
	buildOzoneRelaunchOptions,
	LINUX_X11_ON_WAYLAND_KEY,
	resolveLinuxOzonePlatform,
} from "./linuxOzonePlatform";
import { validateAppLocaleRequest } from "./localeIpc";
import { ensureMediaServer } from "./mediaServer";
import { nativeNumber, nativeT, setNativeLocale } from "./nativeI18n";
import {
	hardenWebContentsNavigation,
	isInternalRendererTarget,
	shouldHardenWebContentsType,
} from "./navigationPolicy";
import { shouldGrantDisplayCapture, shouldGrantMediaPermission } from "./permissionPolicy";
import { ensurePackagedRendererServer, getPackagedRendererBaseUrl } from "./rendererServer";
import { createSaveBeforeCloseController } from "./saveBeforeClose";
import { createTrayDoubleClickDetector, platformReportsTrayDoubleClick } from "./trayDoubleClick";

import {
	beginHudCaptureProtection,
	cancelHiddenHudRestoreOnActivation,
	createEditorWindow,
	createHudOverlayWindow,
	createSourceSelectorWindow,
	getHudOverlayWindow,
	isHudOverlayMousePassthroughSupported,
	reassertHudOverlayMousePassthrough as reassertHudOverlayMouseState,
	setHudOverlayRecordingActive,
	shouldRestoreHiddenHudOnActivation,
} from "./windows";

const electronMainDir = path.dirname(fileURLToPath(import.meta.url));
const IS_SMOKE_EXPORT = process.env.QURIRECORD_SMOKE_EXPORT === "1";
let startupWindowsReady = false;
initializeInstanceSession();

function ignoreBrokenConsolePipe(stream: NodeJS.WritableStream | undefined) {
	stream?.on("error", (error: NodeJS.ErrnoException) => {
		if (error.code === "EPIPE" || error.code === "EIO") {
			return;
		}
		throw error;
	});
}

ignoreBrokenConsolePipe(process.stdout);
ignoreBrokenConsolePipe(process.stderr);
installAppProcessDiagnostics();

for (const gpuSwitch of getGpuBlocklistOverrideSwitches()) {
	app.commandLine.appendSwitch(gpuSwitch);
}

app.on("web-contents-created", (_event, contents) => {
	if (!shouldHardenWebContentsType(contents.getType())) {
		return;
	}

	hardenWebContentsNavigation(contents, (url) => shell.openExternal(url));
});

function configureGpuAccelerationSwitches() {
	const { useAngle, useGl, disableFeatures, enableSoftwareWebGl, allowWebGlAfterGpuReset } =
		getGpuSwitches(process.platform, process.env);
	if (useAngle) {
		app.commandLine.appendSwitch("use-angle", useAngle);
	}
	if (useGl) {
		app.commandLine.appendSwitch("use-gl", useGl);
	}
	if (disableFeatures && disableFeatures.length > 0) {
		app.commandLine.appendSwitch("disable-features", disableFeatures.join(","));
	}
	if (enableSoftwareWebGl) {
		app.commandLine.appendSwitch("enable-unsafe-swiftshader");
	}
	if (allowWebGlAfterGpuReset) {
		app.commandLine.appendSwitch("disable-domain-blocking-for-3d-apis");
	}
}

async function logSmokeExportGpuDiagnostics() {
	if (!IS_SMOKE_EXPORT) {
		return;
	}

	try {
		console.log("[smoke-export] GPU feature status", JSON.stringify(app.getGPUFeatureStatus()));
		console.log("[smoke-export] GPU info", JSON.stringify(await app.getGPUInfo("basic")));
	} catch (error) {
		console.warn("[smoke-export] Failed to read GPU diagnostics:", error);
	}
}

configureGpuAccelerationSwitches();

function configureLinuxOzonePlatform() {
	// Settings are read straight off disk: this has to run before the app is ready.
	const ozonePlatform = resolveLinuxOzonePlatform(process.platform, process.env, process.argv, {
		x11OnWayland: readAppSetting(LINUX_X11_ON_WAYLAND_KEY) !== false,
	});
	if (!ozonePlatform) return;
	// The platform has to be on the command line from the start; see the helper.
	const { execPath, args } = buildOzoneRelaunchOptions(process.argv, process.env, ozonePlatform);
	spawn(execPath ?? process.execPath, args, { detached: true, stdio: "ignore" }).unref();
	app.exit(0);
}

configureLinuxOzonePlatform();

async function ensureRecordingsDir() {
	try {
		await fs.mkdir(RECORDINGS_DIR, { recursive: true });
		console.log("RECORDINGS_DIR:", RECORDINGS_DIR);
		console.log("User Data Path:", app.getPath("userData"));
	} catch (error) {
		console.error("Failed to create recordings directory:", error);
	}
}

// The built directory structure
//
// ├─┬─┬ dist
// │ │ └── index.html
// │ │
// │ ├─┬ dist-electron
// │ │ ├── main.js
// │ │ └── preload.js
// │
process.env.APP_ROOT = path.join(electronMainDir, "..");

// Use ['ENV_NAME'] avoid vite:define plugin - Vite@2.x
export const VITE_DEV_SERVER_URL = process.env["VITE_DEV_SERVER_URL"];
export const MAIN_DIST = path.join(process.env.APP_ROOT, "dist-electron");
export const RENDERER_DIST = path.join(process.env.APP_ROOT, "dist");
const IS_DEV = Boolean(VITE_DEV_SERVER_URL);

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL
	? path.join(process.env.APP_ROOT, "public")
	: RENDERER_DIST;

function getTrustedCaptureDocumentBaseUrls(): string[] {
	const trustedUrls = [pathToFileURL(path.join(RENDERER_DIST, "index.html")).href];

	if (VITE_DEV_SERVER_URL) {
		trustedUrls.push(VITE_DEV_SERVER_URL);
	}

	const packagedRendererBaseUrl = getPackagedRendererBaseUrl();
	if (packagedRendererBaseUrl) {
		trustedUrls.push(new URL("/", packagedRendererBaseUrl).href);
	}

	return trustedUrls;
}

ipcMain.handle("set-app-locale", (event, locale: unknown) => {
	if (!validateAppLocaleRequest(event, locale, getTrustedCaptureDocumentBaseUrls())) {
		throw new Error("Invalid app locale request");
	}
	setNativeLocale(locale);
	setupApplicationMenu();
	updateTrayMenu(desktopRecordingActive);
	refreshDesktopPresenceLocale();
	try {
		return writeAppSetting("qurirecord.locale", locale);
	} catch (error) {
		console.warn("Could not save app locale:", error);
		return false;
	}
});

function isHudWebContents(webContents: Electron.WebContents | null): boolean {
	if (!webContents || webContents.isDestroyed()) {
		return false;
	}

	const hudWindow = getHudOverlayWindow();
	return Boolean(hudWindow && hudWindow.webContents === webContents);
}

// Window references
let mainWindow: BrowserWindow | null = null;
let sourceSelectorWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let trayContextMenu: Menu | null = null;
let selectedSourceName = "";
type TrayCaptureDevice = { deviceId: string; label: string };
type TrayCaptureState = {
	countdownDelay: number;
	systemAudioEnabled: boolean;
	microphoneEnabled: boolean;
	microphoneDeviceId: string;
	microphones: TrayCaptureDevice[];
	cameraEnabled: boolean;
	cameraDeviceId: string;
	cameras: TrayCaptureDevice[];
};
// The main process cannot enumerate media devices; the HUD renderer publishes
// its list and selection here so the tray menu can mirror and drive them.
// Matches the renderer default in src/hooks/useRecorderPreferences.ts.
const DEFAULT_TRAY_COUNTDOWN_DELAY = 3;
function emptyTrayCaptureState(): TrayCaptureState {
	return {
		countdownDelay: DEFAULT_TRAY_COUNTDOWN_DELAY,
		systemAudioEnabled: false,
		microphoneEnabled: false,
		microphoneDeviceId: "default",
		microphones: [],
		cameraEnabled: false,
		cameraDeviceId: "default",
		cameras: [],
	};
}
let trayCaptureState = emptyTrayCaptureState();
// The tray menu is the only place the countdown delay can be chosen now.
const TRAY_COUNTDOWN_OPTIONS = [0, 3, 5, 10];
let trayCaptureSender: Electron.WebContents | null = null;
let openProjectDashboardFromMain: ((section: "projects" | "settings") => void) | null = null;
let editorHasUnsavedChanges = false;
const exportingRenderers = new Set<number>();
const observedExportRenderers = new WeakSet<Electron.WebContents>();
let isForceClosing = false;
let isAppQuitting = false;
let isCreatingMainWindow = false;
let isCreatingEditorWindow = false;
// Multiple app instances are supported. Recording handlers acquire the OS
// instance lock only while a recording is starting or capturing.

const APP_PROTOCOL = appProtocol(IS_DEV);
// Lets a browser link (e.g. "Open in QuriRecord") that launched a new process on
// Windows/Linux bring the running instance forward instead of a new window.
const appLinks = createAppLinkRelay({
	directory: path.join(app.getPath("userData"), "app-links"),
	protocol: APP_PROTOCOL,
});

/** Bring QuriRecord forward after a sign-in return or an "Open in QuriRecord" link. */
function bringAppForward() {
	if (isAppQuitting) return;
	focusOrCreateMainWindow();
	// Windows refuses focus() from a background process (the browser owns the
	// foreground), so the window would only flash in the taskbar. Briefly making
	// it topmost is permitted and leaves it above other apps once cleared.
	// Windows that are already always-on-top (the HUD, toasts) are left alone.
	if (process.platform !== "win32") return;
	const target = mainWindow;
	if (!target || target.isDestroyed() || !target.isVisible() || target.isAlwaysOnTop()) return;
	target.setAlwaysOnTop(true);
	target.focus();
	target.setAlwaysOnTop(false);
}

/** True when a running instance accepted this launch's activation link. */
async function forwardActivationLink(): Promise<boolean> {
	if (process.platform === "darwin") return false;
	if (findActivationLink(process.argv, APP_PROTOCOL)) return appLinks.forward();
	// In a source checkout the OS starts `qurirecord-dev://` links without the dev
	// server environment, so look for the running development app explicitly.
	if (!app.isPackaged && findActivationLink(process.argv, "qurirecord-dev"))
		return createAppLinkRelay({
			directory: path.join(app.getPath("appData"), "QuriRecord-dev", "app-links"),
			protocol: "qurirecord-dev",
		}).forward();
	// Repeated clicks on the shortcut bring the running app forward instead of
	// opening another instance with its own recording controls.
	if (
		shouldForwardPlainLaunch({
			platform: process.platform,
			isPackaged: app.isPackaged,
			smokeExport: IS_SMOKE_EXPORT,
		})
	) {
		if (await appLinks.forward()) return true;
		// The relay only listens once startup finishes, so clicks during another
		// launch's startup find nobody. Electron's lock settles that race: the first
		// launch keeps it and later ones exit, raising "second-instance" there.
		return !app.requestSingleInstanceLock({ qurirecordDesktopLaunch: true });
	}
	return false;
}

function closeEditorWindowBypassingUnsavedPrompt(window: BrowserWindow | null) {
	if (!window || window.isDestroyed()) {
		return;
	}

	if (isEditorWindow(window)) {
		isForceClosing = true;
		editorHasUnsavedChanges = false;
	}
	window.close();
}

// Closing the editor window leaves QuriRecord ready to record instead of
// quitting it. macOS keeps the app alive by itself; the others have to put the
// HUD back, or the last window closing takes the whole app down.
const EDITOR_CLOSES_TO_HUD = process.platform === "win32" || process.platform === "linux";

function closeEditorWindowToHud(window: BrowserWindow | null) {
	if (!window || window.isDestroyed()) {
		return;
	}

	// The HUD renderer normally remains hidden while the editor is open so
	// recording finalization can continue. Restore that HUD before destroying
	// the editor, keeping QuriRecord in its ready-to-record state on the taskbar.
	window.hide();
	if (mainWindow === window) {
		mainWindow = null;
	}
	createWindow();
	closeEditorWindowBypassingUnsavedPrompt(window);
}

function restoreWindowSafely(window: BrowserWindow | null) {
	if (!window || window.isDestroyed()) {
		return;
	}

	if (!isEditorWindow(window) && process.platform === "win32") {
		showHudOverlayFromTray();
		return;
	}

	if (window.isMinimized()) {
		window.restore();
	}

	if (!window.isVisible()) {
		window.show();
	}

	window.moveTop();
	window.focus();
}

function getExistingEditorWindow(): BrowserWindow | null {
	return (
		BrowserWindow.getAllWindows().find(
			(window) => !window.isDestroyed() && isEditorWindow(window),
		) ?? null
	);
}

// Tray Icons (lazily created after app is ready to avoid accessing Electron APIs too early)
let defaultTrayIcon: ReturnType<typeof getTrayIcon> | null = null;
let recordingTrayIcon: ReturnType<typeof getTrayIcon> | null = null;

function getPlatformAppIconFilename(size: 32 | 128 | 512) {
	const baseName = process.platform === "darwin" ? "qurirecordmac" : "qurirecord";
	return `app-icons/${baseName}-${size}.png`;
}

function getDefaultTrayIcon() {
	if (!defaultTrayIcon) {
		defaultTrayIcon = getTrayIcon(getPlatformAppIconFilename(32));
	}
	return defaultTrayIcon;
}

function getRecordingTrayIcon() {
	if (!recordingTrayIcon) {
		recordingTrayIcon = getTrayIcon("rec-button.png");
	}
	return recordingTrayIcon;
}

function showHudOverlayFromTray() {
	const hud = getHudOverlayWindow();
	if (!hud) {
		return false;
	}

	if (hud.isMinimized()) {
		hud.restore();
	}

	if (process.platform === "win32" && isHudOverlayMousePassthroughSupported()) {
		hud.showInactive();
		hud.moveTop();
		reassertHudOverlayMouseState();
		return true;
	}

	hud.show();
	hud.moveTop();
	hud.focus();
	return true;
}

ipcMain.on("set-has-unsaved-changes", (_event, hasChanges: boolean) => {
	editorHasUnsavedChanges = hasChanges;
});

ipcMain.on("set-export-in-progress", (event, active: unknown) => {
	const window = BrowserWindow.fromWebContents(event.sender);
	if (!window || !isEditorWindow(window) || typeof active !== "boolean") return;
	const id = event.sender.id;
	if (active) {
		if (!observedExportRenderers.has(event.sender)) {
			observedExportRenderers.add(event.sender);
			event.sender.once("destroyed", () => exportingRenderers.delete(id));
		}
		exportingRenderers.add(id);
	} else {
		exportingRenderers.delete(id);
	}
});

function createWindow() {
	if (!startupWindowsReady) return;

	if (isCreatingMainWindow) {
		return;
	}

	if (mainWindow && !mainWindow.isDestroyed()) {
		restoreWindowSafely(mainWindow);
		return;
	}

	const existingHudWindow = getHudOverlayWindow();
	if (existingHudWindow) {
		mainWindow = existingHudWindow;
		restoreWindowSafely(existingHudWindow);
		return;
	}

	// Launch goes straight to the recording controls. The permissions window is
	// still reachable on demand (macOS), but nothing greets a new install.
	createRecordingControls();
}

function createRecordingControls() {
	const existingHud = getHudOverlayWindow();
	if (existingHud) {
		mainWindow = existingHud;
		restoreWindowSafely(existingHud);
		return;
	}
	isCreatingMainWindow = true;
	try {
		const createdHudWindow = createHudOverlayWindow();
		mainWindow = createdHudWindow;
		prewarmMonitorHandles();
		createdHudWindow.once("closed", () => {
			recordingFocus.stop();
			if (mainWindow === createdHudWindow) {
				mainWindow = null;
			}
		});
	} finally {
		isCreatingMainWindow = false;
	}
}

function focusOrCreateMainWindow() {
	if (!startupWindowsReady) return;
	if (!mainWindow || mainWindow.isDestroyed()) {
		const existingHud = getHudOverlayWindow();
		if (existingHud && !existingHud.isDestroyed()) {
			mainWindow = existingHud;
		} else {
			createWindow();
			return;
		}
	}

	if (mainWindow && !mainWindow.isDestroyed()) {
		// On Linux/Wayland, focus() often doesn't take effect (compositor ignores it). Apps like Telegram
		// work because they receive an XDG activation token via StatusNotifierItem.ProvideXdgActivationToken;
		// Electron's tray doesn't handle that yet. Workaround: destroy and recreate the HUD so the new
		// window gets focus (creation path works). Only for HUD, not editor.
		// Never recreate the HUD while it owns an active recording.
		if (
			process.platform === "linux" &&
			!desktopRecordingActive &&
			!mainWindow.isFocused() &&
			!isEditorWindow(mainWindow)
		) {
			const win = mainWindow;
			mainWindow = null;
			win.once("closed", () => createWindow());
			win.destroy();
			return;
		}

		// On Win32 with mouse passthrough enabled (Win11+), calling
		// show/moveTop/focus on the transparent HUD overlay permanently corrupts
		// setIgnoreMouseEvents forwarding, making it click-through.  Only focus
		// the editor window; the HUD is alwaysOnTop so it doesn't need explicit
		// focus.  On Win10 (passthrough disabled), the HUD is always interactive
		// and can be safely shown/restored.
		if (
			process.platform === "win32" &&
			!isEditorWindow(mainWindow) &&
			isHudOverlayMousePassthroughSupported()
		) {
			showHudOverlayFromTray();
			return;
		}

		mainWindow.show();
		if (mainWindow.isMinimized()) mainWindow.restore();
		mainWindow.moveTop();
		mainWindow.focus();
	}
}

function isEditorWindow(window: BrowserWindow) {
	return window.webContents.getURL().includes("windowType=editor");
}

function isOwnedEditorWindow(window: BrowserWindow): boolean {
	return (
		!window.isDestroyed() &&
		BrowserWindow.fromId(window.id) === window &&
		!window.webContents.isDestroyed() &&
		isEditorWindow(window) &&
		getTrustedCaptureDocumentBaseUrls().some((base) =>
			isInternalRendererTarget(base, window.webContents.getURL()),
		)
	);
}

function sendEditorMenuAction(channel: ProjectMenuAction, capturedTarget?: BrowserWindow) {
	if (!startupWindowsReady) return;
	if (capturedTarget) {
		if (isOwnedEditorWindow(capturedTarget)) capturedTarget.webContents.send(channel);
		return;
	}
	let targetWindow = BrowserWindow.getFocusedWindow() ?? mainWindow;

	if (!targetWindow || targetWindow.isDestroyed() || !isEditorWindow(targetWindow)) {
		createEditorWindowWrapper();
		targetWindow = mainWindow;
		if (!targetWindow || targetWindow.isDestroyed()) return;

		const send = () => {
			if (!targetWindow || targetWindow.isDestroyed()) return;
			targetWindow.webContents.send(channel);
		};
		if (targetWindow.webContents.isLoadingMainFrame())
			targetWindow.webContents.once("did-finish-load", send);
		else send();
		return;
	}

	targetWindow.webContents.send(channel);
}

function setupApplicationMenu() {
	const isMac = process.platform === "darwin";
	const template: Electron.MenuItemConstructorOptions[] = [];
	const editorMenus = createEditorCommandMenus({
		translate: nativeT,
		onProjectAction: sendEditorMenuAction,
	});
	if (!isMac)
		editorMenus[0].submenu.push(
			{ type: "separator" },
			{ label: nativeT("quit"), role: "quit", accelerator: "CmdOrCtrl+Q" },
		);
	if (isMac) {
		template.push({
			label: app.name,
			submenu: [
				{ label: nativeT("about"), role: "about" },
				{ type: "separator" },
				{ label: nativeT("services"), role: "services" },
				{ type: "separator" },
				{ label: nativeT("hide"), role: "hide" },
				{ label: nativeT("hideOthers"), role: "hideOthers" },
				{ label: nativeT("unhide"), role: "unhide" },
				{ type: "separator" },
				{ label: nativeT("quit"), role: "quit" },
			],
		});
	}

	template.push(
		...editorMenus,
		{
			label: nativeT("view"),
			submenu: [
				{ label: nativeT("reload"), role: "reload" },
				{ label: nativeT("forceReload"), role: "forceReload" },
				{ label: nativeT("toggleDevTools"), role: "toggleDevTools" },
				{ type: "separator" },
				{ label: nativeT("resetZoom"), role: "resetZoom" },
				{ label: nativeT("zoomIn"), role: "zoomIn" },
				{ label: nativeT("zoomOut"), role: "zoomOut" },
				{ type: "separator" },
				{ label: nativeT("toggleFullscreen"), role: "togglefullscreen" },
			],
		},
		{
			label: nativeT("window"),
			submenu: isMac
				? [
						{ label: nativeT("minimize"), role: "minimize" },
						{ label: nativeT("zoom"), role: "zoom" },
						{ type: "separator" },
						{ label: nativeT("front"), role: "front" },
					]
				: [
						{ label: nativeT("minimize"), role: "minimize" },
						{ label: nativeT("close"), role: "close" },
					],
		},
	);

	const menu = Menu.buildFromTemplate(template);
	Menu.setApplicationMenu(menu);
}

function isPrimaryTrayClick(event: unknown) {
	const button =
		event && typeof event === "object" && "button" in event
			? (event as { button?: number | string }).button
			: undefined;
	return button === undefined || button === 0 || button === "left";
}

function activateDesktopEntryPoint() {
	activateFromDesktopIcon({
		stopRecording: stopRecordingFromDesktopIcon,
		getPriorityWindow: () => null,
		getHudWindow: getHudOverlayWindow,
		restoreHiddenHud: shouldRestoreHiddenHudOnActivation(),
		showHud: () => {
			showHudOverlayFromTray();
		},
		showMain: focusOrCreateMainWindow,
	});
}

function createTray() {
	tray = new Tray(getDefaultTrayIcon());
	if (process.platform === "darwin") tray.setIgnoreDoubleClickEvents(true);
	const activate = activateDesktopEntryPoint;
	const openHome = () => openProjectDashboardFromMain?.("projects");
	const countTrayClick = createTrayDoubleClickDetector();
	tray.on("click", (event) => {
		if (!isPrimaryTrayClick(event)) {
			return;
		}

		activate();
		// Where the tray reports no double click of its own, pair the clicks here.
		if (!platformReportsTrayDoubleClick(process.platform) && countTrayClick()) openHome();
	});

	// Double-click opens Home, the same destination as the menu's Home item.
	// macOS ignores double clicks above, by its own convention.
	tray.on("double-click", openHome);

	if (process.platform === "win32" || process.platform === "darwin") {
		tray.on("right-click", () => {
			if (process.platform === "darwin" && app.dock && !app.dock.isVisible())
				updateTrayMenu(desktopRecordingActive);
			if (!tray || !trayContextMenu) {
				return;
			}

			tray.popUpContextMenu(trayContextMenu);
		});
	}
}

function shouldUseTray() {
	return (
		process.platform === "linux" || process.platform === "win32" || desktopPresenceNeedsTray()
	);
}

function getPublicAssetPath(filename: string) {
	return path.join(process.env.VITE_PUBLIC || RENDERER_DIST, filename);
}

function getAppImage(filename: string) {
	return nativeImage.createFromPath(getPublicAssetPath(filename));
}

function getTrayIcon(filename: string) {
	return getAppImage(filename).resize({
		width: 24,
		height: 24,
		quality: "best",
	});
}

function syncDockIcon() {
	// Packaged builds use the system-rendered Icon Composer asset in the app bundle.
	if (process.platform !== "darwin" || app.isPackaged || !app.dock) {
		return;
	}

	const dockIcon = getAppImage(getPlatformAppIconFilename(512));
	if (!dockIcon.isEmpty()) {
		app.dock.setIcon(dockIcon);
	}
}

let desktopRecordingActive = false;

/**
 * The global record shortcut: the same as pressing the recording panel's record
 * button, even while the panel is hidden in the tray. The panel decides what
 * that press means - start, cancel a countdown, or stop - from its own state.
 */
function pressRecordFromShortcut() {
	const hud = getHudOverlayWindow();
	if (!hud || hud.webContents.isDestroyed()) {
		focusOrCreateMainWindow();
		return;
	}
	hud.webContents.send("record-shortcut-pressed");
}

function requestStopRecording() {
	// Capture belongs to the HUD, which can outlive the current main/editor window.
	for (const win of BrowserWindow.getAllWindows()) {
		if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
			win.webContents.send("stop-recording-from-tray");
		}
	}
}

function readTrayCaptureDevices(value: unknown): TrayCaptureDevice[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((entry) => {
		if (!entry || typeof entry !== "object") return [];
		const { deviceId, label } = entry as { deviceId?: unknown; label?: unknown };
		if (typeof deviceId !== "string" || !deviceId) return [];
		return [{ deviceId, label: typeof label === "string" && label ? label : deviceId }];
	});
}

ipcMain.on("hud-capture-device-state", (event, payload: unknown) => {
	// Only the HUD owns these preferences; ignore anything else claiming them.
	if (!isHudWebContents(event.sender) || !payload || typeof payload !== "object") return;
	const sender = event.sender;
	if (trayCaptureSender !== sender) {
		trayCaptureSender = sender;
		sender.once("destroyed", () => {
			if (trayCaptureSender !== sender) return;
			trayCaptureSender = null;
			trayCaptureState = emptyTrayCaptureState();
			updateTrayMenu(desktopRecordingActive);
		});
	}
	const state = payload as Partial<TrayCaptureState>;
	trayCaptureState = {
		countdownDelay:
			typeof state.countdownDelay === "number" &&
			TRAY_COUNTDOWN_OPTIONS.includes(state.countdownDelay)
				? state.countdownDelay
				: DEFAULT_TRAY_COUNTDOWN_DELAY,
		systemAudioEnabled: state.systemAudioEnabled === true,
		microphoneEnabled: state.microphoneEnabled === true,
		microphoneDeviceId:
			typeof state.microphoneDeviceId === "string" ? state.microphoneDeviceId : "default",
		microphones: readTrayCaptureDevices(state.microphones),
		cameraEnabled: state.cameraEnabled === true,
		cameraDeviceId: typeof state.cameraDeviceId === "string" ? state.cameraDeviceId : "default",
		cameras: readTrayCaptureDevices(state.cameras),
	};
	updateTrayMenu(desktopRecordingActive);
});

function refreshTrayPresence() {
	if (shouldUseTray()) {
		if (!tray) createTray();
		updateTrayMenu(desktopRecordingActive);
	} else if (tray) {
		tray.destroy();
		tray = null;
		trayContextMenu = null;
	}
}

function sendHudCaptureDeviceCommand(command: {
	kind: "microphone" | "camera" | "systemAudio" | "countdown";
	enabled?: boolean;
	deviceId?: string;
	delay?: number;
}) {
	const sender = trayCaptureSender;
	if (!sender || sender.isDestroyed()) return;
	sender.send("hud-capture-device-command", command);
}

/** The countdown picker left the HUD bar; the delay is chosen here instead. */
function createTrayCountdownMenuItem(): Electron.MenuItemConstructorOptions {
	const formatDelay = (delay: number) =>
		delay === 0
			? nativeT("noDelay")
			: nativeNumber(delay, { style: "unit", unit: "second", unitDisplay: "short" });
	return {
		label: nativeT("countdownDelay"),
		enabled: Boolean(trayCaptureSender && !trayCaptureSender.isDestroyed()),
		submenu: TRAY_COUNTDOWN_OPTIONS.map((delay) => ({
			label: formatDelay(delay),
			type: "radio" as const,
			checked: delay === trayCaptureState.countdownDelay,
			click: () => sendHudCaptureDeviceCommand({ kind: "countdown", delay }),
		})),
	};
}

/** Mirrors one HUD capture input as a tray checkbox plus a device submenu. */
function createTrayCaptureMenuItems(
	kind: "microphone" | "camera",
): Electron.MenuItemConstructorOptions[] {
	const microphone = kind === "microphone";
	const enabled = microphone
		? trayCaptureState.microphoneEnabled
		: trayCaptureState.cameraEnabled;
	const devices = microphone ? trayCaptureState.microphones : trayCaptureState.cameras;
	const selectedDeviceId = microphone
		? trayCaptureState.microphoneDeviceId
		: trayCaptureState.cameraDeviceId;
	const reachable = Boolean(trayCaptureSender && !trayCaptureSender.isDestroyed());
	const selected = devices.find((device) => device.deviceId === selectedDeviceId);
	const emptyLabel = nativeT(microphone ? "noMicrophones" : "noCameras");
	return [
		{
			label: nativeT(kind),
			type: "checkbox",
			checked: enabled,
			enabled: reachable,
			click: () => sendHudCaptureDeviceCommand({ kind, enabled: !enabled }),
		},
		{
			label: selected?.label ?? devices[0]?.label ?? emptyLabel,
			enabled: reachable && devices.length > 0,
			submenu: devices.length
				? devices.map((device) => ({
						label: device.label,
						type: "radio" as const,
						checked: device.deviceId === selectedDeviceId,
						click: () =>
							sendHudCaptureDeviceCommand({ kind, deviceId: device.deviceId }),
					}))
				: [{ label: emptyLabel, enabled: false }],
		},
	];
}

function updateTrayMenu(recording: boolean = false) {
	if (!tray) return;
	const trayIcon = recording ? getRecordingTrayIcon() : getDefaultTrayIcon();
	const trayToolTip = recording
		? nativeT("stopTooltip", { source: selectedSourceName })
		: "QuriRecord";
	const menuTemplate: Electron.MenuItemConstructorOptions[] = recording
		? [
				{
					label: nativeT("showRecordingPanel"),
					click: () => {
						if (!showHudOverlayFromTray()) {
							focusOrCreateMainWindow();
						}
					},
				},
				{
					label: nativeT("stopRecording"),
					click: requestStopRecording,
				},
			]
		: [
				{
					label: nativeT("showRecordingPanel"),
					click: () => {
						if (!showHudOverlayFromTray()) {
							focusOrCreateMainWindow();
						}
					},
				},
				{
					label: nativeT("home"),
					click: () => openProjectDashboardFromMain?.("projects"),
				},
				{
					label: nativeT("settings"),
					click: () => openProjectDashboardFromMain?.("settings"),
				},
				{ type: "separator" },
				// Computer audio, microphone, camera and the countdown delay live here
				// only: the HUD bar no longer carries any of them.
				{
					label: nativeT("systemAudio"),
					type: "checkbox",
					checked: trayCaptureState.systemAudioEnabled,
					enabled: Boolean(trayCaptureSender && !trayCaptureSender.isDestroyed()),
					click: () =>
						sendHudCaptureDeviceCommand({
							kind: "systemAudio",
							enabled: !trayCaptureState.systemAudioEnabled,
						}),
				},
				...createTrayCaptureMenuItems("microphone"),
				...createTrayCaptureMenuItems("camera"),
				createTrayCountdownMenuItem(),
				{ type: "separator" },
				{
					label: nativeT("quit"),
					click: () => {
						app.quit();
					},
				},
			];
	const focused = BrowserWindow.getFocusedWindow();
	const target = captureEditorMenuTarget(
		focused && isOwnedEditorWindow(focused) ? focused : mainWindow,
		isOwnedEditorWindow,
	);
	const menu = Menu.buildFromTemplate(
		withHiddenDockEditorMenus(menuTemplate, {
			platform: process.platform,
			dockVisible: app.dock?.isVisible() ?? true,
			translate: nativeT,
			onProjectAction: sendEditorMenuAction,
			target,
		}),
	);
	trayContextMenu = menu;
	tray.setImage(trayIcon);
	tray.setToolTip(trayToolTip);
	// A native macOS context menu consumes the primary click. Keep that click
	// available for stopping capture, and open the menu on right-click instead.
	if (process.platform === "linux") {
		tray.setContextMenu(menu);
	}
}

function createEditorWindowWrapper(inactive = false, background = false) {
	cancelHiddenHudRestoreOnActivation();
	const existingEditorWindow = getExistingEditorWindow();
	if (existingEditorWindow) {
		mainWindow = existingEditorWindow;
		restoreWindowSafely(existingEditorWindow);
		return existingEditorWindow;
	}

	if (isCreatingEditorWindow) {
		const currentWindow = mainWindow;
		if (currentWindow && !currentWindow.isDestroyed()) {
			return currentWindow;
		}

		const currentEditorWindow = getExistingEditorWindow();
		if (currentEditorWindow) {
			mainWindow = currentEditorWindow;
			return currentEditorWindow;
		}
	}

	isCreatingEditorWindow = true;
	const previousWindow = mainWindow;
	if (previousWindow && !previousWindow.isDestroyed()) {
		const closingEditorWindow = isEditorWindow(previousWindow);

		if (closingEditorWindow) {
			closeEditorWindowBypassingUnsavedPrompt(previousWindow);
		} else {
			// It's the HUD or another window. Hide it instead of closing so background
			// tasks (like webcam finalizing) can finish in its renderer process.
			previousWindow.hide();
		}

		if (!closingEditorWindow) {
			isForceClosing = false;
		}
		if (mainWindow === previousWindow) {
			mainWindow = null;
		}
	}
	const editorWindow = createEditorWindow(inactive, background);
	mainWindow = editorWindow;
	editorHasUnsavedChanges = false;

	editorWindow.on("closed", () => {
		if (mainWindow === editorWindow) {
			mainWindow = null;
		}
		isCreatingEditorWindow = false;
		isForceClosing = false;
		editorHasUnsavedChanges = false;
	});

	const closeAfterSave = () => {
		if (EDITOR_CLOSES_TO_HUD && !isAppQuitting) closeEditorWindowToHud(editorWindow);
		else closeEditorWindowBypassingUnsavedPrompt(editorWindow);
	};
	let closeSaveRequestId = 0;
	const closeSave = createSaveBeforeCloseController({
		requestSave: () =>
			editorWindow.webContents.send("request-save-before-close", ++closeSaveRequestId),
		subscribe: (done) => {
			const saved = (event: Electron.IpcMainEvent, success: unknown, requestId: unknown) => {
				if (event.sender === editorWindow.webContents && requestId === closeSaveRequestId)
					done(success === true);
			};
			ipcMain.on("save-before-close-done", saved);
			return () => ipcMain.removeListener("save-before-close-done", saved);
		},
		offerDiscard: async () => {
			const result = await dialog.showMessageBox(editorWindow, {
				type: "warning",
				buttons: [nativeT("discardClose"), nativeT("cancel")],
				defaultId: 1,
				cancelId: 1,
				title: nativeT("saveFailedTitle"),
				message: nativeT("saveFailedMessage"),
			});
			return result.response === 0;
		},
		close: closeAfterSave,
		cancel: () => {
			isAppQuitting = false;
		},
	});
	editorWindow.once("closed", closeSave.dispose);
	editorWindow.on("close", (event) => {
		if (isForceClosing || !editorHasUnsavedChanges) {
			if (EDITOR_CLOSES_TO_HUD && !isForceClosing && !isAppQuitting) {
				event.preventDefault();
				closeEditorWindowToHud(editorWindow);
			}
			return;
		}
		event.preventDefault();
		closeSave.start();
	});

	return editorWindow;
}

function createSourceSelectorWindowWrapper() {
	sourceSelectorWindow = createSourceSelectorWindow();
	sourceSelectorWindow.on("closed", () => {
		sourceSelectorWindow = null;
	});
	return sourceSelectorWindow;
}

// On macOS, applications and their menu bar stay active until the user quits
// explicitly with Cmd + Q.
app.on("before-quit", () => {
	recordingFocus.stop();
	isAppQuitting = true;
	void clearRecordingTrashUndo().catch((error) =>
		console.warn("Could not clear recording undo cache", error),
	);
	killWindowsCaptureProcess();
	killLinuxPortalCaptureProcess();
	showCursor();
});

// "quit" cannot be cancelled (unlike before-quit, which an unsaved editor can
// cancel), so both relays stay available until the app really exits.
app.on("quit", () => {
	void appLinks.close();
});

let quitCleanupState: "idle" | "waiting" | "ready" = "idle";
app.on("will-quit", (event) => {
	setRecordingZoomShortcutActive(false);
	disposeRecordShortcut();
	if (quitCleanupState === "ready") return;
	if (quitCleanupState === "waiting") {
		event.preventDefault();
		return;
	}
	const cleanup = cleanupNativeVideoExportSessions();
	const diagnosticWrites = drainAppProcessDiagnostics();
	// A cancelled before-quit must leave completed outputs available for Save Again.
	const streams = cleanupAllExportStreams();
	if (!cleanup && !diagnosticWrites && !streams) return;
	event.preventDefault();
	quitCleanupState = "waiting";
	let timeout: NodeJS.Timeout | undefined;
	const deadline = new Promise<void>((resolve) => {
		timeout = setTimeout(resolve, 3000);
	});
	void Promise.race([Promise.allSettled([cleanup, diagnosticWrites, streams]), deadline]).finally(
		() => {
			clearTimeout(timeout);
			quitCleanupState = "ready";
			app.quit();
		},
	);
});

app.on("window-all-closed", () => {
	if (IS_SMOKE_EXPORT || process.platform !== "darwin") {
		app.quit();
	}
});

app.on("activate", activateDesktopEntryPoint);

app.on("second-instance", async (_event, _commandLine, _workingDirectory, additionalData) => {
	if (
		(additionalData as { qurirecordDesktopLaunch?: boolean })?.qurirecordDesktopLaunch === true
	) {
		bringAppForward();
	} else {
		activateDesktopEntryPoint();
	}
});

// Register all IPC handlers when app is ready
app.whenReady().then(async () => {
	setNativeLocale(String(readAppSetting("qurirecord.locale") || app.getLocale()));
	if (process.defaultApp && process.argv[1]) {
		app.setAsDefaultProtocolClient(APP_PROTOCOL, process.execPath, [
			path.resolve(process.argv[1]),
		]);
	} else {
		app.setAsDefaultProtocolClient(APP_PROTOCOL);
	}
	if (await forwardActivationLink()) {
		// A running instance came forward; this launcher has no window.
		app.quit();
		return;
	}
	if (isAppQuitting) return;
	if (process.platform === "win32" && !process.windowsStore) {
		// Dev gets its own taskbar identity; sharing the installed app's ID makes
		// Windows show the installed shortcut's icon for dev windows.
		app.setAppUserModelId(IS_DEV ? "dev.qurirecord.app.dev" : "dev.qurirecord.app");
	}

	session.defaultSession.setPermissionCheckHandler(
		(webContents, permission, requestingOrigin, details) => {
			return shouldGrantMediaPermission(
				{
					permission,
					isTrustedCaptureWindow: isHudWebContents(webContents),
					isMainFrame: details.isMainFrame,
					currentDocumentUrl: webContents?.getURL() ?? "",
					// Electron 39 may supply the last committed document URL, including its
					// query, in the requestingOrigin argument for media checks.
					requestingUrl: details.requestingUrl ?? requestingOrigin,
					securityOrigins:
						details.securityOrigin === undefined ? [] : [details.securityOrigin],
				},
				getTrustedCaptureDocumentBaseUrls(),
			);
		},
	);

	session.defaultSession.setPermissionRequestHandler(
		(webContents, permission, callback, details) => {
			const securityOrigin = "securityOrigin" in details ? details.securityOrigin : undefined;

			callback(
				shouldGrantMediaPermission(
					{
						permission,
						isTrustedCaptureWindow: isHudWebContents(webContents),
						isMainFrame: details.isMainFrame,
						currentDocumentUrl: webContents.getURL(),
						requestingUrl: details.requestingUrl,
						securityOrigins: securityOrigin === undefined ? [] : [securityOrigin],
					},
					getTrustedCaptureDocumentBaseUrls(),
				),
			);
		},
	);

	// QuriRecord does not use WebHID, Web Serial, or WebUSB. Do not grant devices by default.
	session.defaultSession.setDevicePermissionHandler(() => false);

	// macOS prompts for camera and microphone access at the point of use. Asking
	// here blocks the first window behind two modal OS permission flows and makes
	// a fresh install look hung. Windows has no equivalent request API, so retain
	// its diagnostic warnings.
	if (process.platform === "win32") {
		const cameraStatus = systemPreferences.getMediaAccessStatus("camera");
		const micStatus = systemPreferences.getMediaAccessStatus("microphone");
		if (cameraStatus !== "granted") {
			console.warn(
				`[permissions] Camera access is "${cameraStatus}" — webcam may not work. Check Windows Settings > Privacy > Camera.`,
			);
		}
		if (micStatus !== "granted") {
			console.warn(
				`[permissions] Microphone access is "${micStatus}" — mic recording may not work. Check Windows Settings > Privacy > Microphone.`,
			);
		}
	}

	ipcMain.on("hud-overlay-close", () => {
		const hud = getHudOverlayWindow();
		if (hud) {
			console.log("[main] Closing HUD window via hud-overlay-close");
			hud.close();
		}

		// If this was the last window (or we are in a state where we should quit), do it.
		// We use a small delay to allow window.close() to propagate.
		setTimeout(() => {
			const windows = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
			if (windows.length === 0) {
				console.log("[main] No windows left, quitting app");
				app.quit();
			}
		}, 100);
	});
	syncDockIcon();
	initializeDesktopPresence({
		refreshDockIcon: syncDockIcon,
		refreshEntryPoints: refreshTrayPresence,
		stopRecording: requestStopRecording,
		onRecordingOwnerLost: () => {
			desktopRecordingActive = false;
			setHudOverlayRecordingActive(false);
			setDesktopPresenceRecording(false);
		},
		stopIcon: getAppImage("rec-button.png").resize({ width: 16, height: 16 }),
	});
	setupApplicationMenu();
	initializeAppUpdater();
	initializeRecordShortcut(pressRecordFromShortcut);
	await Promise.all([
		ensureRecordingsDir(),
		!VITE_DEV_SERVER_URL
			? ensurePackagedRendererServer(RENDERER_DIST).catch((error) => {
					console.warn(
						"[renderer-server] Failed to start packaged renderer server:",
						error,
					);
				})
			: Promise.resolve(),
		ensureMediaServer().catch((error) => {
			console.warn("[media-server] Failed to start media server:", error);
		}),
	]);

	({ openProjectDashboard: openProjectDashboardFromMain } = registerIpcHandlers(
		createEditorWindowWrapper,
		createSourceSelectorWindowWrapper,
		{
			findEditor: getExistingEditorWindow,
			canReload: () => !editorHasUnsavedChanges && exportingRenderers.size === 0,
		},
		() => sourceSelectorWindow,
		(recording: boolean, sourceName: string) => {
			selectedSourceName = sourceName;
			setHudOverlayRecordingActive(recording);
			desktopRecordingActive = recording;
			setDesktopPresenceRecording(recording);
			if (recording) {
				reassertHudOverlayMouseState();
			}
			// Idle updates also follow cancelled starts and discarded recordings.
			// Only the explicit editor handoff should reveal/focus the editor.
		},
	));
	startupWindowsReady = true;
	// The tray used to appear only once desktop presence changed. It is now an
	// entry point from launch, alongside the recording controls.
	refreshTrayPresence();
	if (process.platform !== "darwin") {
		void appLinks.listen(bringAppForward);
		app.on("browser-window-focus", () => void appLinks.markFocused());
	}

	if (IS_SMOKE_EXPORT || process.env.QURIRECORD_DEV_OPEN_RECORDING_INPUT) {
		await logSmokeExportGpuDiagnostics();
		if (IS_SMOKE_EXPORT) {
			const smokeSource =
				process.env.QURIRECORD_SMOKE_EXPORT_PROJECT ??
				process.env.QURIRECORD_SMOKE_EXPORT_INPUT ??
				"<missing input>";
			console.log(`[smoke-export] Starting editor smoke export for ${smokeSource}`);
		} else {
			console.log(
				`[dev-open-recording] Starting editor for ${process.env.QURIRECORD_DEV_OPEN_RECORDING_INPUT}`,
			);
		}
		createEditorWindowWrapper();
		return;
	}

	createWindow();
	// Older builds may have trashed projects without knowing about their WebP cache.
	// Keep disk maintenance off the Home critical path, even with multiple instances.
	if (usesPrimaryInstanceSession())
		setTimeout(() => void pruneOrphanProjectThumbnails(), 5000).unref();
	// Resolve getDisplayMedia to the source chosen in QuriRecord or the Linux portal.
	//
	// IMPORTANT: The callback must receive a plain { id, name } Video object.
	// Passing the full DesktopCapturerSource (with thumbnail, appIcon, etc.)
	// via an unsafe cast breaks Electron's internal cursor-constraint
	// propagation and causes cursor: 'never' from the renderer to be silently
	// ignored by the native capture pipeline.
	session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
		// Electron accepts null for denial, but its generated Streams type omits it.
		const respond = callback as (streams: Electron.Streams | null) => void;
		let video: Awaited<ReturnType<typeof resolveDisplayMediaSource>>;
		try {
			const frame = request.frame;
			const isLiveFrame = Boolean(frame && !frame.isDestroyed());
			const requestingWebContents =
				isLiveFrame && frame ? electronWebContents.fromFrame(frame) : undefined;
			const isHudMainFrame = Boolean(
				isLiveFrame &&
					requestingWebContents &&
					isHudWebContents(requestingWebContents) &&
					frame === requestingWebContents.mainFrame,
			);

			if (
				!shouldGrantDisplayCapture(
					{
						isTrustedCaptureWindow: isHudMainFrame,
						isMainFrame: Boolean(isLiveFrame && frame?.parent === null),
						currentDocumentUrl: isLiveFrame ? (frame?.url ?? "") : "",
						securityOrigin: request.securityOrigin,
						videoRequested: request.videoRequested,
					},
					getTrustedCaptureDocumentBaseUrls(),
				)
			) {
				respond(null);
				return;
			}

			// Browser and Linux portal capture starts as soon as this callback
			// resolves, before recording-state-changed is emitted.
			beginHudCaptureProtection();

			const acceptPortal =
				requestingWebContents &&
				process.platform === "linux" &&
				isLikelyLinuxWaylandSession(process.env) &&
				isLinuxWaylandPointerCaptureAvailable()
					? beginPortalPicker(requestingWebContents.id)
					: undefined;
			let pickedDisplay: string | null = null;
			video = await resolveDisplayMediaSource({
				platform: process.platform,
				env: process.env,
				selectedSourceId: getSelectedSourceId(),
				onPortalDisplay: (id) => {
					pickedDisplay = id;
				},
				getSources: () =>
					desktopCapturer.getSources({
						types: ["screen", "window"],
						thumbnailSize: { width: 0, height: 0 },
					}),
			});
			if (video && acceptPortal && requestingWebContents) {
				try {
					const display = await confirmPortalDisplay(
						pickedDisplay,
						screen.getAllDisplays(),
						(options) => dialog.showMessageBox(options),
					);
					if (
						!frame ||
						frame.isDestroyed() ||
						requestingWebContents.isDestroyed() ||
						requestingWebContents.mainFrame !== frame ||
						!isHudWebContents(requestingWebContents)
					) {
						respond(null);
						return;
					}
					acceptPortal(display);
				} catch (error) {
					// Pointer tracking is optional. Preserve a valid video grant.
					console.warn("Could not confirm the shared monitor", error);
					acceptPortal(null);
				}
			}
		} catch (error) {
			console.error("setDisplayMediaRequestHandler error:", error);
			video = null;
		}
		respond(video ? { video } : null);
	});
});
