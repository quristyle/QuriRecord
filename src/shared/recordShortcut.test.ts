import { describe, expect, it } from "vitest";
import {
	acceleratorFromKeyEvent,
	DEFAULT_RECORD_SHORTCUT,
	formatRecordShortcut,
	normalizeRecordShortcut,
	resolveRecordShortcut,
} from "./recordShortcut";

const press = (
	code: string,
	mods: Partial<Record<"ctrl" | "alt" | "shift" | "meta", boolean>>,
) => ({
	code,
	ctrlKey: Boolean(mods.ctrl),
	altKey: Boolean(mods.alt),
	shiftKey: Boolean(mods.shift),
	metaKey: Boolean(mods.meta),
});

describe("resolveRecordShortcut", () => {
	it("defaults to Super + Shift + Ctrl + S", () => {
		expect(DEFAULT_RECORD_SHORTCUT).toBe("Control+Shift+Super+S");
		expect(resolveRecordShortcut(null)).toBe(DEFAULT_RECORD_SHORTCUT);
		expect(resolveRecordShortcut("nonsense")).toBe(DEFAULT_RECORD_SHORTCUT);
	});

	it("keeps a saved shortcut and an explicit off", () => {
		expect(resolveRecordShortcut("Alt+Shift+R")).toBe("Alt+Shift+R");
		expect(resolveRecordShortcut("")).toBe("");
	});
});

describe("normalizeRecordShortcut", () => {
	it("puts modifiers in one order and accepts aliases", () => {
		expect(normalizeRecordShortcut("super+ctrl+shift+s")).toBe("Control+Shift+Super+S");
		expect(normalizeRecordShortcut("Cmd+Option+1")).toBe("Alt+Super+1");
		expect(normalizeRecordShortcut("Control++")).toBe("Control+Plus");
	});

	it("refuses a bare key except the F keys", () => {
		expect(normalizeRecordShortcut("S")).toBeNull();
		expect(normalizeRecordShortcut("F9")).toBe("F9");
		expect(normalizeRecordShortcut("Shift+Hyper+S")).toBeNull();
		expect(normalizeRecordShortcut(42)).toBeNull();
	});
});

describe("acceleratorFromKeyEvent", () => {
	it("reads the physical key, whatever the layout types", () => {
		expect(
			acceleratorFromKeyEvent(press("KeyS", { ctrl: true, shift: true, meta: true })),
		).toBe("Control+Shift+Super+S");
		expect(acceleratorFromKeyEvent(press("ArrowUp", { alt: true }))).toBe("Alt+Up");
		expect(acceleratorFromKeyEvent(press("Numpad3", { ctrl: true }))).toBe("Control+num3");
	});

	it("waits while only modifiers are down", () => {
		expect(acceleratorFromKeyEvent(press("ShiftLeft", { shift: true }))).toBeNull();
		expect(acceleratorFromKeyEvent(press("KeyS", {}))).toBeNull();
	});
});

describe("formatRecordShortcut", () => {
	it("names the Super key the way each desktop does", () => {
		expect(formatRecordShortcut("Control+Shift+Super+S", "win32")).toBe(
			"Ctrl + Shift + Win + S",
		);
		expect(formatRecordShortcut("Control+Shift+Super+S", "linux")).toBe(
			"Ctrl + Shift + Super + S",
		);
		expect(formatRecordShortcut("Control+Shift+Super+S", "darwin")).toBe("⌃⇧⌘S");
		expect(formatRecordShortcut("", "linux")).toBe("");
	});
});
