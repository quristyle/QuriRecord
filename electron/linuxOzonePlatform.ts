import { isLikelyLinuxWaylandSession } from "./ipc/register/sourceMapping";

const PLATFORM_OVERRIDE_ENV = "QURIRECORD_OZONE_PLATFORM";

/** Saved answer to "run the windows on XWayland?", read before the app is ready. */
export const LINUX_X11_ON_WAYLAND_KEY = "qurirecord.application.linuxX11OnWayland";

function hasOzoneArgument(argv: readonly string[]): boolean {
	return argv.some(
		(arg) =>
			arg === "--ozone-platform" ||
			arg === "--ozone-platform-hint" ||
			arg.startsWith("--ozone-platform=") ||
			arg.startsWith("--ozone-platform-hint="),
	);
}

/**
 * Whether this session can be asked to run on XWayland, which is the only thing
 * the preference changes. An X11 session is already there, and without an X
 * server (no XWayland) there is nothing to switch to.
 */
export function supportsLinuxX11OnWayland(
	platform: NodeJS.Platform,
	env: NodeJS.ProcessEnv,
): boolean {
	return platform === "linux" && Boolean(env.DISPLAY?.trim()) && isLikelyLinuxWaylandSession(env);
}

/**
 * Which Ozone platform to ask Electron for, or null to leave its own choice alone.
 *
 * Wayland hands window placement to the compositor: setPosition and center do
 * nothing there, so the recording HUD cannot sit bottom-center the way it does
 * on Windows and macOS, and GNOME drops it in the middle of whichever screen
 * has focus. Partial click-through is out too — a Wayland input region is all
 * or nothing — so the full-screen overlay those platforms use is not an option
 * either. Running the windows on XWayland restores placement, HUD dragging and
 * the X11 input shape. Capture is unaffected: on a Wayland session it runs in
 * the portal helper process, which reads the session from the environment.
 */
export function resolveLinuxOzonePlatform(
	platform: NodeJS.Platform,
	env: NodeJS.ProcessEnv,
	argv: readonly string[],
	{ x11OnWayland = true }: { x11OnWayland?: boolean } = {},
): string | null {
	if (platform !== "linux") return null;
	// Whoever launched the app gets the last word, then the environment.
	if (hasOzoneArgument(argv)) return null;

	const override = env[PLATFORM_OVERRIDE_ENV]?.trim().toLowerCase();
	if (override === "x11" || override === "wayland") return override;
	if (override) return null;
	if (env.ELECTRON_OZONE_PLATFORM_HINT?.trim()) return null;

	if (!supportsLinuxX11OnWayland(platform, env)) return null;
	return x11OnWayland ? "x11" : null;
}

/**
 * How to start over with the platform on the command line.
 *
 * Appending the switch from here instead leaves the GPU process on the backend
 * Electron had already settled on: it dies on startup over and over and no
 * window ever appears. Only a launch that carries the flag from the start holds
 * together, so the first process hands over to one that does. The flag it adds
 * keeps the new process from doing this again. An AppImage hands over to its own
 * path, since the mount the running binary sits in goes away with the process -
 * which is also why app.relaunch cannot do this: the helper it leaves behind to
 * wait for us lives in that mount and dies with it.
 */
export function buildOzoneRelaunchOptions(
	argv: readonly string[],
	env: NodeJS.ProcessEnv,
	ozonePlatform: string,
): { execPath?: string; args: string[] } {
	const args = [...argv.slice(1), `--ozone-platform=${ozonePlatform}`];
	const appImage = env.APPIMAGE?.trim();
	return appImage ? { execPath: appImage, args } : { args };
}
