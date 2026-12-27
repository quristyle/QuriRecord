/** Where people get QuriRecord by hand, and where the app sends them when it cannot update itself. */
export const DOWNLOADS_PAGE_URL = "https://jsini.co.kr/ko/downloads";

export const AUTOMATIC_UPDATE_KEY = "qurirecord.update.automatic";

/** On unless the user turns it off. */
export function automaticUpdatesEnabled(stored: unknown): boolean {
	return stored !== false;
}

/**
 * Whether this build can put a new version in place of itself.
 *
 * Windows hands over to the NSIS installer. On Linux only an AppImage can be
 * swapped out, and the running one says so in the environment. macOS updates go
 * through Squirrel.Mac, which refuses an app that is not signed - and we do not
 * sign one, so there the settings screen offers the downloads page instead.
 */
export function supportsSelfUpdate(
	platform: NodeJS.Platform,
	isPackaged: boolean,
	env: NodeJS.ProcessEnv,
): boolean {
	if (!isPackaged) return false;
	if (platform === "win32") return true;
	if (platform === "linux") return Boolean(env.APPIMAGE?.trim());
	return false;
}

/** Long enough that a running app is not a visitor, short enough to catch a release the same day. */
export const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** The app waits this long after launch before its first look, so a start is never slowed. */
export const UPDATE_FIRST_CHECK_DELAY_MS = 30_000;
