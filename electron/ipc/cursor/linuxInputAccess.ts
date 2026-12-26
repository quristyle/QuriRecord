import { execFile } from "node:child_process";
import { constants as fsConstants } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import { promisify } from "node:util";
import { isLikelyLinuxWaylandSession } from "../register/sourceMapping";

const execFileAsync = promisify(execFile);
const INPUT_GROUP = "input";
const USERMOD_PATHS = ["/usr/sbin/usermod", "/sbin/usermod", "/usr/bin/usermod"];
// A login name, as useradd accepts it. Nothing else is handed to pkexec.
const USERNAME = /^[a-z_][a-z0-9_-]{0,30}\$?$/;

export type LinuxInputAccess = {
	/** Whether clicks depend on this at all. */
	supported: boolean;
	/** A pointer device can be read right now, so clicks are being seen. */
	readable: boolean;
	/** The account is in the group already; the session it signed in with is not. */
	pendingRelogin: boolean;
};

/**
 * Whether reading clicks depends on the input group here.
 *
 * Wayland tells no client where other windows are clicked, so capture reads the
 * button presses from the evdev devices instead, and those belong to the input
 * group. An X11 session has the ordinary hook and needs none of this.
 */
export function supportsLinuxInputAccess(
	platform: NodeJS.Platform,
	env: NodeJS.ProcessEnv,
): boolean {
	return platform === "linux" && isLikelyLinuxWaylandSession(env);
}

/** The members of one group, from a getent or /etc/group line. */
export function parseGroupMembers(entries: string, group: string): string[] {
	for (const line of entries.split("\n")) {
		const [name, , , members] = line.split(":");
		if (name === group) return (members ?? "").split(",").filter(Boolean);
	}
	return [];
}

async function pointerDeviceReadable(): Promise<boolean> {
	let names: string[];
	try {
		names = await fs.readdir("/dev/input");
	} catch {
		return false;
	}
	for (const name of names) {
		if (!/^event[0-9]+$/.test(name)) continue;
		try {
			await fs.access(`/dev/input/${name}`, fsConstants.R_OK);
			return true;
		} catch {
			// Keep looking: a single readable device is enough to see clicks.
		}
	}
	return false;
}

async function inInputGroup(username: string): Promise<boolean> {
	try {
		const { stdout } = await execFileAsync("getent", ["group", INPUT_GROUP]);
		return parseGroupMembers(stdout, INPUT_GROUP).includes(username);
	} catch {
		// No getent, or no such group: the file is the only other place to look.
	}
	try {
		const entries = await fs.readFile("/etc/group", "utf8");
		return parseGroupMembers(entries, INPUT_GROUP).includes(username);
	} catch {
		return false;
	}
}

export async function readLinuxInputAccess(
	platform: NodeJS.Platform = process.platform,
	env: NodeJS.ProcessEnv = process.env,
): Promise<LinuxInputAccess> {
	if (!supportsLinuxInputAccess(platform, env)) {
		return { supported: false, readable: true, pendingRelogin: false };
	}
	const readable = await pointerDeviceReadable();
	if (readable) return { supported: true, readable: true, pendingRelogin: false };
	let username = "";
	try {
		username = os.userInfo().username;
	} catch {
		// Without a name there is nothing to look up and nothing to add.
	}
	const member = username ? await inInputGroup(username) : false;
	return { supported: true, readable: false, pendingRelogin: member };
}

async function resolveUsermod(): Promise<string | null> {
	for (const candidate of USERMOD_PATHS) {
		try {
			await fs.access(candidate, fsConstants.X_OK);
			return candidate;
		} catch {
			// Distributions disagree about where it lives.
		}
	}
	return null;
}

export type LinuxInputAccessGrant =
	| { success: true; pendingRelogin: boolean }
	| { success: false; cancelled?: boolean; error?: string };

/**
 * Add this account to the input group, asking for the password through polkit.
 *
 * The group takes effect for a session when it signs in, so the answer says a
 * new sign-in is still needed rather than pretending clicks work right away.
 */
export async function grantLinuxInputAccess(
	platform: NodeJS.Platform = process.platform,
	env: NodeJS.ProcessEnv = process.env,
): Promise<LinuxInputAccessGrant> {
	if (!supportsLinuxInputAccess(platform, env)) {
		return { success: false, error: "unsupported" };
	}
	let username: string;
	try {
		username = os.userInfo().username;
	} catch (error) {
		return { success: false, error: String(error) };
	}
	if (!USERNAME.test(username)) return { success: false, error: "unsupported" };
	const usermod = await resolveUsermod();
	if (!usermod) return { success: false, error: "usermod-missing" };
	try {
		await execFileAsync("pkexec", [usermod, "-aG", INPUT_GROUP, username]);
	} catch (error) {
		// pkexec answers 126 when the dialog is dismissed or the rule says no.
		const code = (error as { code?: number }).code;
		if (code === 126 || code === 127) return { success: false, cancelled: code === 126 };
		return { success: false, error: String(error) };
	}
	return { success: true, pendingRelogin: !(await pointerDeviceReadable()) };
}
