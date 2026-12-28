import { globalShortcut, ipcMain } from "electron";
import {
	DEFAULT_RECORD_SHORTCUT,
	normalizeRecordShortcut,
	RECORD_SHORTCUT_KEY,
	resolveRecordShortcut,
} from "../src/shared/recordShortcut";
import { readAppSetting, writeAppSetting } from "./appSettingsStore";

export type RecordShortcutState = {
	/** Electron accelerator, or "" when the shortcut is turned off. */
	accelerator: string;
	defaultAccelerator: string;
	/** False when another app (or the desktop) already holds the combination. */
	registered: boolean;
	platform: NodeJS.Platform;
	/** Set when the requested combination could not be registered and was not saved. */
	rejected?: string;
};

let current = "";
let registered = false;
let trigger: () => void = () => undefined;
let initialized = false;

function register(accelerator: string): boolean {
	if (!accelerator) return false;
	try {
		return globalShortcut.register(accelerator, () => trigger());
	} catch (error) {
		console.warn(`Could not register record shortcut ${accelerator}:`, error);
		return false;
	}
}

function apply(next: string) {
	if (current && registered) globalShortcut.unregister(current);
	current = next;
	registered = register(next);
	if (next && !registered) console.warn(`Record shortcut ${next} is held by another app.`);
}

function state(): RecordShortcutState {
	return {
		accelerator: current,
		defaultAccelerator: DEFAULT_RECORD_SHORTCUT,
		registered,
		platform: process.platform,
	};
}

/** Registers the saved record shortcut and lets settings change it. */
export function initializeRecordShortcut(onPress: () => void) {
	trigger = onPress;
	if (initialized) return;
	initialized = true;
	apply(resolveRecordShortcut(readAppSetting(RECORD_SHORTCUT_KEY)));

	ipcMain.handle("get-record-shortcut", () => state());
	// While settings listens for a new combination, the current one must reach
	// the window instead of starting a recording.
	ipcMain.handle("suspend-record-shortcut", (_event, suspended: unknown) => {
		if (suspended === true) {
			if (current && registered) globalShortcut.unregister(current);
			registered = false;
		} else if (current && !registered) {
			registered = register(current);
		}
		return state();
	});
	ipcMain.handle("set-record-shortcut", (_event, value: unknown) => {
		const next = value === "" ? "" : normalizeRecordShortcut(value);
		if (next === null) return state();
		const previous = current;
		apply(next);
		// Keep the old one when the new one cannot be had, so the user is never
		// left without a shortcut by a combination another app already owns.
		if (next && !registered) {
			apply(previous);
			return { ...state(), rejected: next };
		}
		try {
			writeAppSetting(RECORD_SHORTCUT_KEY, next);
		} catch (error) {
			console.warn("Could not save record shortcut:", error);
		}
		return state();
	});
}

export function disposeRecordShortcut() {
	if (current && registered) globalShortcut.unregister(current);
	registered = false;
}
