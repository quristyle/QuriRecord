import { describe, expect, it } from "vitest";
import {
	buildOzoneRelaunchOptions,
	resolveLinuxOzonePlatform,
	supportsLinuxX11OnWayland,
} from "./linuxOzonePlatform";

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
	});
});

describe("buildOzoneRelaunchOptions", () => {
	it("carries the platform on the command line of the next launch", () => {
		expect(buildOzoneRelaunchOptions(["/opt/qurirecord/qurirecord"], {}, "x11")).toEqual({
			args: ["--ozone-platform=x11"],
		});
	});

	it("keeps the arguments it was started with", () => {
		expect(
			buildOzoneRelaunchOptions(["/usr/bin/electron", ".", "--inspect"], {}, "x11"),
		).toEqual({ args: [".", "--inspect", "--ozone-platform=x11"] });
	});

	it("relaunches an AppImage by its own path, not the mount it runs from", () => {
		expect(
			buildOzoneRelaunchOptions(
				["/tmp/.mount_abc/qurirecord"],
				{ APPIMAGE: "/home/me/QuriRecord.AppImage" },
				"x11",
			),
		).toEqual({ execPath: "/home/me/QuriRecord.AppImage", args: ["--ozone-platform=x11"] });
	});

	it("does not relaunch again, since the flag turns the decision off", () => {
		const { args } = buildOzoneRelaunchOptions(["/opt/qurirecord/qurirecord"], {}, "x11");
		expect(resolveLinuxOzonePlatform("linux", wayland, ["/bin/app", ...args])).toBeNull();
	});
});
