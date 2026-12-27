import { describe, expect, it } from "vitest";
import { automaticUpdatesEnabled, DOWNLOADS_PAGE_URL, supportsSelfUpdate } from "./updatePolicy";

describe("automaticUpdatesEnabled", () => {
	it("is on for a fresh install and off only when turned off", () => {
		expect(automaticUpdatesEnabled(null)).toBe(true);
		expect(automaticUpdatesEnabled(undefined)).toBe(true);
		expect(automaticUpdatesEnabled(true)).toBe(true);
		expect(automaticUpdatesEnabled(false)).toBe(false);
	});
});

describe("supportsSelfUpdate", () => {
	it("updates a packaged Windows build", () => {
		expect(supportsSelfUpdate("win32", true, {})).toBe(true);
	});

	it("updates Linux only when it runs as an AppImage", () => {
		expect(
			supportsSelfUpdate("linux", true, { APPIMAGE: "/home/me/QuriRecord.AppImage" }),
		).toBe(true);
		expect(supportsSelfUpdate("linux", true, {})).toBe(false);
	});

	it("leaves macOS to the downloads page, since the app is not signed", () => {
		expect(supportsSelfUpdate("darwin", true, {})).toBe(false);
	});

	it("never updates a development run", () => {
		expect(supportsSelfUpdate("win32", false, {})).toBe(false);
		expect(
			supportsSelfUpdate("linux", false, { APPIMAGE: "/home/me/QuriRecord.AppImage" }),
		).toBe(false);
	});
});

describe("DOWNLOADS_PAGE_URL", () => {
	it("points at the downloads page", () => {
		expect(DOWNLOADS_PAGE_URL).toBe("https://jsini.co.kr/ko/downloads");
	});
});
