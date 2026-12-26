import { describe, expect, it } from "vitest";
import { parseGroupMembers, supportsLinuxInputAccess } from "./linuxInputAccess";

const wayland = { WAYLAND_DISPLAY: "wayland-0", XDG_SESSION_TYPE: "wayland" };

describe("supportsLinuxInputAccess", () => {
	it("asks for the group only where clicks come from the input devices", () => {
		expect(supportsLinuxInputAccess("linux", wayland)).toBe(true);
		expect(supportsLinuxInputAccess("linux", { DISPLAY: ":0", XDG_SESSION_TYPE: "x11" })).toBe(
			false,
		);
		expect(supportsLinuxInputAccess("win32", wayland)).toBe(false);
		expect(supportsLinuxInputAccess("darwin", wayland)).toBe(false);
	});
});

describe("parseGroupMembers", () => {
	const entries = "video:x:44:quri\ninput:x:994:quri,pat\nplugdev:x:46:\n";

	it("reads the members of the group it was asked for", () => {
		expect(parseGroupMembers(entries, "input")).toEqual(["quri", "pat"]);
		expect(parseGroupMembers(entries, "video")).toEqual(["quri"]);
	});

	it("has no members for an empty or missing group", () => {
		expect(parseGroupMembers(entries, "plugdev")).toEqual([]);
		expect(parseGroupMembers(entries, "wheel")).toEqual([]);
		expect(parseGroupMembers("", "input")).toEqual([]);
	});

	it("does not mistake a member of another group for one of ours", () => {
		expect(parseGroupMembers("sudo:x:27:quri\n", "input")).toEqual([]);
	});
});
