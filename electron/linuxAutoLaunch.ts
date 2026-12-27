import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";

const DESKTOP_ENTRY_FILE = "qurirecord.desktop";

/**
 * Where every desktop looks for what to start at login. Electron's
 * setLoginItemSettings does nothing on Linux, so the entry is ours to write.
 */
export function linuxAutostartFile(env: NodeJS.ProcessEnv, home: string): string {
	const configHome = env.XDG_CONFIG_HOME?.trim();
	// The XDG spec ignores a relative XDG_CONFIG_HOME.
	const base = configHome && isAbsolute(configHome) ? configHome : join(home, ".config");
	return join(base, "autostart", DESKTOP_ENTRY_FILE);
}

/**
 * The command the desktop runs at login. An AppImage must be started through
 * its own path: the mount the running binary sits in goes away with the
 * process, and its name carries the version, so an update moves it.
 */
export function linuxAutostartCommand(env: NodeJS.ProcessEnv, execPath: string): string {
	return env.APPIMAGE?.trim() || execPath;
}

function quoteExecValue(command: string): string {
	// Desktop Entry spec: backslash-escape these inside the quotes, %% for a percent.
	const escaped = command.replace(/[\\"`$]/g, (character) => `\\${character}`);
	return `"${escaped.replace(/%/g, "%%")}"`;
}

export function buildLinuxAutostartEntry(command: string): string {
	return `${[
		"[Desktop Entry]",
		"Type=Application",
		"Name=QuriRecord",
		`Exec=${quoteExecValue(command)}`,
		"Icon=qurirecord",
		"Terminal=false",
		"X-GNOME-Autostart-enabled=true",
	].join("\n")}\n`;
}

/**
 * Whether an entry is on. A desktop's own startup-applications screen turns one
 * off by marking the file rather than deleting it, and that answer is the user's.
 */
export function autostartEntryEnabled(contents: string): boolean {
	let enabled = true;
	for (const line of contents.split(/\r?\n/)) {
		const separator = line.indexOf("=");
		if (separator < 0) continue;
		const key = line.slice(0, separator).trim();
		const value = line
			.slice(separator + 1)
			.trim()
			.toLowerCase();
		if (key === "Hidden" && value === "true") enabled = false;
		if (key === "X-GNOME-Autostart-enabled" && value === "false") enabled = false;
	}
	return enabled;
}

export function isLinuxAutoLaunchEnabled(env = process.env, home = homedir()): boolean {
	try {
		return autostartEntryEnabled(readFileSync(linuxAutostartFile(env, home), "utf-8"));
	} catch {
		// No entry, or none we can read: nothing starts this at login.
		return false;
	}
}

export function setLinuxAutoLaunch(
	enabled: boolean,
	env = process.env,
	home = homedir(),
	execPath = process.execPath,
): void {
	const file = linuxAutostartFile(env, home);
	if (!enabled) {
		rmSync(file, { force: true });
		return;
	}
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, buildLinuxAutostartEntry(linuxAutostartCommand(env, execPath)), {
		mode: 0o644,
	});
}

/** Point an existing entry at where the app is now, since an update moves it. */
export function refreshLinuxAutoLaunch(
	env = process.env,
	home = homedir(),
	execPath = process.execPath,
): void {
	try {
		if (isLinuxAutoLaunchEnabled(env, home)) setLinuxAutoLaunch(true, env, home, execPath);
	} catch {
		/* Autostart is not worth failing a launch over. */
	}
}
