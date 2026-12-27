import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	autostartEntryEnabled,
	buildLinuxAutostartEntry,
	isLinuxAutoLaunchEnabled,
	linuxAutostartCommand,
	linuxAutostartFile,
	refreshLinuxAutoLaunch,
	setLinuxAutoLaunch,
} from "./linuxAutoLaunch";

const homes: string[] = [];

function makeHome() {
	const home = mkdtempSync(join(tmpdir(), "qurirecord-autostart-"));
	homes.push(home);
	return home;
}

afterEach(() => {
	for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

describe("linuxAutostartFile", () => {
	it("writes where the desktop reads", () => {
		expect(linuxAutostartFile({}, "/home/me")).toBe(
			"/home/me/.config/autostart/qurirecord.desktop",
		);
		expect(linuxAutostartFile({ XDG_CONFIG_HOME: "/home/me/cfg" }, "/home/me")).toBe(
			"/home/me/cfg/autostart/qurirecord.desktop",
		);
	});

	it("ignores a relative XDG_CONFIG_HOME, as the spec does", () => {
		expect(linuxAutostartFile({ XDG_CONFIG_HOME: "cfg" }, "/home/me")).toBe(
			"/home/me/.config/autostart/qurirecord.desktop",
		);
	});
});

describe("linuxAutostartCommand", () => {
	it("starts an AppImage by its own path, not the mount it runs from", () => {
		expect(
			linuxAutostartCommand(
				{ APPIMAGE: "/home/me/QuriRecord.AppImage" },
				"/tmp/.mount_abc/qurirecord",
			),
		).toBe("/home/me/QuriRecord.AppImage");
	});

	it("falls back to the running executable", () => {
		expect(linuxAutostartCommand({}, "/opt/QuriRecord/qurirecord")).toBe(
			"/opt/QuriRecord/qurirecord",
		);
	});
});

describe("buildLinuxAutostartEntry", () => {
	it("quotes a path with spaces so the desktop runs one command", () => {
		expect(buildLinuxAutostartEntry("/home/me/My Apps/QuriRecord.AppImage")).toContain(
			'Exec="/home/me/My Apps/QuriRecord.AppImage"',
		);
	});

	it("escapes what the desktop entry format reserves", () => {
		expect(buildLinuxAutostartEntry('/home/me/50% "fun"/app')).toContain(
			'Exec="/home/me/50%% \\"fun\\"/app"',
		);
	});
});

describe("autostartEntryEnabled", () => {
	it("reads our own entry as on", () => {
		expect(autostartEntryEnabled(buildLinuxAutostartEntry("/opt/app"))).toBe(true);
	});

	it("honors an entry the desktop turned off instead of deleting", () => {
		expect(autostartEntryEnabled("[Desktop Entry]\nHidden=true\n")).toBe(false);
		expect(autostartEntryEnabled("[Desktop Entry]\nX-GNOME-Autostart-enabled=false\n")).toBe(
			false,
		);
	});
});

describe("setLinuxAutoLaunch", () => {
	it("turns autostart on and off again", () => {
		const home = makeHome();
		expect(isLinuxAutoLaunchEnabled({}, home)).toBe(false);
		setLinuxAutoLaunch(true, {}, home, "/opt/QuriRecord/qurirecord");
		expect(isLinuxAutoLaunchEnabled({}, home)).toBe(true);
		expect(readFileSync(linuxAutostartFile({}, home), "utf-8")).toContain(
			'Exec="/opt/QuriRecord/qurirecord"',
		);
		setLinuxAutoLaunch(false, {}, home);
		expect(isLinuxAutoLaunchEnabled({}, home)).toBe(false);
	});

	it("turns off an entry that is not there", () => {
		const home = makeHome();
		expect(() => setLinuxAutoLaunch(false, {}, home)).not.toThrow();
	});
});

describe("refreshLinuxAutoLaunch", () => {
	it("points an entry at where an updated AppImage is now", () => {
		const home = makeHome();
		setLinuxAutoLaunch(true, { APPIMAGE: "/home/me/QuriRecord-1.0.0.AppImage" }, home, "/x");
		refreshLinuxAutoLaunch({ APPIMAGE: "/home/me/QuriRecord-1.1.0.AppImage" }, home, "/x");
		expect(readFileSync(linuxAutostartFile({}, home), "utf-8")).toContain(
			'Exec="/home/me/QuriRecord-1.1.0.AppImage"',
		);
	});

	it("leaves an entry the user turned off alone", () => {
		const home = makeHome();
		setLinuxAutoLaunch(true, {}, home, "/opt/old/qurirecord");
		const file = linuxAutostartFile({}, home);
		writeFileSync(file, `${readFileSync(file, "utf-8")}Hidden=true\n`);
		refreshLinuxAutoLaunch({}, home, "/opt/new/qurirecord");
		expect(readFileSync(file, "utf-8")).toContain('Exec="/opt/old/qurirecord"');
	});
});
