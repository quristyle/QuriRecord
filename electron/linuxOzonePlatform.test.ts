import { describe, expect, it } from "vitest";
import { resolveLinuxOzonePlatform, supportsLinuxX11OnWayland } from "./linuxOzonePlatform";

const wayland = { DISPLAY: ":0", WAYLAND_DISPLAY: "wayland-0", XDG_SESSION_TYPE: "wayland" };

describe("resolveLinuxOzonePlatform", () => {
	it("runs the windows on XWayland so the HUD keeps its place", () => {
		expect(resolveLinuxOzonePlatform("linux", wayland, [])).toBe("x11");
	});

	it("leaves an X11 session alone", () => {
		expect(
			resolveLinuxOzonePlatform("linux", { DISPLAY: ":0", XDG_SESSION_TYPE: "x11" }, []),
		).toBeNull();
	});

	it("stays on Wayland when there is no X server to fall back to", () => {
		expect(
			resolveLinuxOzonePlatform(
				"linux",
				{ WAYLAND_DISPLAY: "wayland-0", XDG_SESSION_TYPE: "wayland" },
				[],
			),
		).toBeNull();
	});

	it("keeps out of the way of an explicit launch", () => {
		expect(
			resolveLinuxOzonePlatform("linux", wayland, ["--ozone-platform=wayland"]),
		).toBeNull();
		expect(
			resolveLinuxOzonePlatform("linux", wayland, ["--ozone-platform-hint=auto"]),
		).toBeNull();
		expect(
			resolveLinuxOzonePlatform(
				"linux",
				{ ...wayland, ELECTRON_OZONE_PLATFORM_HINT: "auto" },
				[],
			),
		).toBeNull();
	});

	it("takes the platform from QURIRECORD_OZONE_PLATFORM", () => {
		expect(
			resolveLinuxOzonePlatform(
				"linux",
				{ ...wayland, QURIRECORD_OZONE_PLATFORM: "wayland" },
				[],
			),
		).toBe("wayland");
		expect(
			resolveLinuxOzonePlatform(
				"linux",
				{ DISPLAY: ":0", XDG_SESSION_TYPE: "x11", QURIRECORD_OZONE_PLATFORM: "X11" },
				[],
			),
		).toBe("x11");
		expect(
			resolveLinuxOzonePlatform(
				"linux",
				{ ...wayland, QURIRECORD_OZONE_PLATFORM: "nonsense" },
				[],
			),
		).toBeNull();
	});

	it("stays on Wayland when the preference is turned off", () => {
		expect(resolveLinuxOzonePlatform("linux", wayland, [], { x11OnWayland: false })).toBeNull();
		// The environment still outranks the saved preference.
		expect(
			resolveLinuxOzonePlatform(
				"linux",
				{ ...wayland, QURIRECORD_OZONE_PLATFORM: "x11" },
				[],
				{
					x11OnWayland: false,
				},
			),
		).toBe("x11");
	});

	it("leaves a development run on Wayland, where X11 loses the GPU process", () => {
		expect(resolveLinuxOzonePlatform("linux", wayland, [], { packaged: false })).toBeNull();
		// Asking for it by hand still works while developing.
		expect(
			resolveLinuxOzonePlatform(
				"linux",
				{ ...wayland, QURIRECORD_OZONE_PLATFORM: "x11" },
				[],
				{
					packaged: false,
				},
			),
		).toBe("x11");
	});

	it("leaves the other platforms to Electron", () => {
		expect(resolveLinuxOzonePlatform("win32", wayland, [])).toBeNull();
		expect(resolveLinuxOzonePlatform("darwin", wayland, [])).toBeNull();
	});
});

describe("supportsLinuxX11OnWayland", () => {
	it("offers the choice only where there is an XWayland to switch to", () => {
		expect(supportsLinuxX11OnWayland("linux", wayland)).toBe(true);
		expect(
			supportsLinuxX11OnWayland("linux", {
				WAYLAND_DISPLAY: "wayland-0",
				XDG_SESSION_TYPE: "wayland",
			}),
		).toBe(false);
		expect(supportsLinuxX11OnWayland("linux", { DISPLAY: ":0", XDG_SESSION_TYPE: "x11" })).toBe(
			false,
		);
		expect(supportsLinuxX11OnWayland("win32", wayland)).toBe(false);
		expect(supportsLinuxX11OnWayland("linux", wayland, false)).toBe(false);
	});
});
