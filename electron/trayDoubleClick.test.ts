import { describe, expect, it } from "vitest";
import { createTrayDoubleClickDetector, platformReportsTrayDoubleClick } from "./trayDoubleClick";

describe("platformReportsTrayDoubleClick", () => {
	it("leaves the pairing to the tray where Electron reports it", () => {
		expect(platformReportsTrayDoubleClick("darwin")).toBe(true);
		expect(platformReportsTrayDoubleClick("win32")).toBe(true);
		expect(platformReportsTrayDoubleClick("linux")).toBe(false);
	});
});

describe("createTrayDoubleClickDetector", () => {
	it("answers the second click of a pair", () => {
		const click = createTrayDoubleClickDetector(500);
		expect(click(1000)).toBe(false);
		expect(click(1300)).toBe(true);
	});

	it("leaves two slow clicks as two single clicks", () => {
		const click = createTrayDoubleClickDetector(500);
		expect(click(1000)).toBe(false);
		expect(click(1600)).toBe(false);
		expect(click(1900)).toBe(true);
	});

	it("starts over after a pair, so three clicks are not two", () => {
		const click = createTrayDoubleClickDetector(500);
		click(1000);
		expect(click(1100)).toBe(true);
		expect(click(1200)).toBe(false);
		expect(click(1300)).toBe(true);
	});
});
