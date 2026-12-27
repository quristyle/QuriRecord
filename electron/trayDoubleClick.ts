/** How long after a click a second one still counts as a double click. */
export const TRAY_DOUBLE_CLICK_WINDOW_MS = 500;

/**
 * Whether the tray itself reports a double click. Electron raises that event on
 * macOS and Windows only; a Linux desktop that talks to the icon at all sends
 * plain clicks, so there they have to be paired up here.
 */
export function platformReportsTrayDoubleClick(platform: NodeJS.Platform): boolean {
	return platform === "darwin" || platform === "win32";
}

export function createTrayDoubleClickDetector(windowMs = TRAY_DOUBLE_CLICK_WINDOW_MS) {
	let first: number | null = null;
	/** True on the click that completes a pair; a third click starts over. */
	return function countClick(now: number = Date.now()): boolean {
		if (first !== null && now - first <= windowMs) {
			first = null;
			return true;
		}
		first = now;
		return false;
	};
}
