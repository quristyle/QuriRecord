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
 * server (no XWayland) there is nothing to switch to. A development run keeps
 * Wayland: its locally built dependencies take the GPU process down on X11,
 * leaving no window at all. `QURIRECORD_OZONE_PLATFORM=x11` still forces it.
 */
export function supportsLinuxX11OnWayland(
	platform: NodeJS.Platform,
	env: NodeJS.ProcessEnv,
	packaged = true,
): boolean {
	return (
		platform === "linux" &&
		packaged &&
		Boolean(env.DISPLAY?.trim()) &&
		isLikelyLinuxWaylandSession(env)
	);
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
	{ x11OnWayland = true, packaged = true }: { x11OnWayland?: boolean; packaged?: boolean } = {},
): string | null {
	if (platform !== "linux") return null;
	// Whoever launched the app gets the last word, then the environment.
	if (hasOzoneArgument(argv)) return null;

	const override = env[PLATFORM_OVERRIDE_ENV]?.trim().toLowerCase();
	if (override === "x11" || override === "wayland") return override;
	if (override) return null;
	if (env.ELECTRON_OZONE_PLATFORM_HINT?.trim()) return null;

	if (!supportsLinuxX11OnWayland(platform, env, packaged)) return null;
	return x11OnWayland ? "x11" : null;
}
