import { app, BrowserWindow, ipcMain } from "electron";
import { autoUpdater } from "electron-updater";
import { readAppSetting, writeAppSetting } from "./appSettingsStore";
import {
	AUTOMATIC_UPDATE_KEY,
	automaticUpdatesEnabled,
	DOWNLOADS_PAGE_URL,
	supportsSelfUpdate,
	UPDATE_CHECK_INTERVAL_MS,
	UPDATE_FIRST_CHECK_DELAY_MS,
} from "./updatePolicy";

export type UpdateStatus =
	| "idle"
	| "checking"
	| "latest"
	| "available"
	| "downloading"
	| "ready"
	| "error";

export type UpdateState = {
	supported: boolean;
	automatic: boolean;
	currentVersion: string;
	status: UpdateStatus;
	version: string | null;
	percent: number;
	error: string | null;
	downloadsUrl: string;
};

let status: UpdateStatus = "idle";
let version: string | null = null;
let percent = 0;
let error: string | null = null;
let initialized = false;
let timer: NodeJS.Timeout | null = null;

function automatic() {
	return automaticUpdatesEnabled(readAppSetting(AUTOMATIC_UPDATE_KEY));
}

function supported() {
	return supportsSelfUpdate(process.platform, app.isPackaged, process.env);
}

function state(): UpdateState {
	return {
		supported: supported(),
		automatic: automatic(),
		currentVersion: app.getVersion(),
		status,
		version,
		percent,
		error,
		downloadsUrl: DOWNLOADS_PAGE_URL,
	};
}

function publish() {
	const next = state();
	for (const win of BrowserWindow.getAllWindows()) {
		if (win.isDestroyed() || win.webContents.isDestroyed()) continue;
		win.webContents.send("update-state", next);
	}
}

function move(next: UpdateStatus, changes: Partial<UpdateState> = {}) {
	status = next;
	if ("version" in changes) version = changes.version ?? null;
	if ("percent" in changes) percent = changes.percent ?? 0;
	error = next === "error" ? (changes.error ?? "Update failed.") : null;
	publish();
}

function listen() {
	autoUpdater.on("checking-for-update", () => move("checking"));
	autoUpdater.on("update-available", (info) => {
		// With automatic updates on, electron-updater is already downloading.
		move(automatic() ? "downloading" : "available", { version: info.version, percent: 0 });
	});
	autoUpdater.on("update-not-available", (info) => move("latest", { version: info.version }));
	autoUpdater.on("download-progress", (progress) =>
		move("downloading", { percent: Math.round(progress.percent) }),
	);
	autoUpdater.on("update-downloaded", (info) =>
		move("ready", { version: info.version, percent: 100 }),
	);
	autoUpdater.on("error", (failure) =>
		move("error", { error: String(failure?.message ?? failure) }),
	);
}

async function check(userAsked: boolean) {
	if (!supported()) return;
	// A user who presses the button means it, even with automatic updates off.
	if (!userAsked && !automatic()) return;
	if (status === "downloading" || status === "ready") return;
	autoUpdater.autoDownload = automatic() || userAsked;
	try {
		await autoUpdater.checkForUpdates();
	} catch (failure) {
		move("error", { error: String((failure as Error)?.message ?? failure) });
	}
}

function schedule() {
	if (timer) clearInterval(timer);
	if (!supported()) return;
	timer = setInterval(() => void check(false), UPDATE_CHECK_INTERVAL_MS);
	setTimeout(() => void check(false), UPDATE_FIRST_CHECK_DELAY_MS).unref?.();
}

export function initializeAppUpdater() {
	if (initialized) return;
	initialized = true;

	// Nothing is installed behind the user's back: a downloaded update waits for
	// the app to close, or for the button in settings.
	autoUpdater.autoDownload = false;
	autoUpdater.autoInstallOnAppQuit = true;
	autoUpdater.logger = null;
	if (supported()) listen();

	ipcMain.handle("get-update-state", () => state());
	ipcMain.handle("set-automatic-updates", (_event, enabled: unknown) => {
		if (typeof enabled !== "boolean") return state();
		writeAppSetting(AUTOMATIC_UPDATE_KEY, enabled);
		publish();
		if (enabled) void check(false);
		return state();
	});
	ipcMain.handle("check-for-updates", async () => {
		await check(true);
		return state();
	});
	ipcMain.handle("download-update", async () => {
		if (!supported() || status !== "available") return state();
		move("downloading", { percent: 0 });
		try {
			await autoUpdater.downloadUpdate();
		} catch (failure) {
			move("error", { error: String((failure as Error)?.message ?? failure) });
		}
		return state();
	});
	ipcMain.handle("install-update", () => {
		if (status !== "ready") return state();
		// Closing the windows ourselves first keeps the save prompt in the way.
		setImmediate(() => autoUpdater.quitAndInstall());
		return state();
	});

	schedule();
	app.once("before-quit", () => {
		if (timer) clearInterval(timer);
		timer = null;
	});
}
