import { describe, expect, it } from "vitest";
import { normalizeCaptureCropRegion, sameCaptureCropRegion } from "./captureCrop";

describe("normalizeCaptureCropRegion", () => {
	it("keeps a crop that lies inside the frame", () => {
		expect(normalizeCaptureCropRegion({ x: 0.25, y: 0.1, width: 0.5, height: 0.4 })).toEqual({
			x: 0.25,
			y: 0.1,
			width: 0.5,
			height: 0.4,
		});
	});

	it("treats the whole frame as no crop", () => {
		expect(normalizeCaptureCropRegion({ x: 0, y: 0, width: 1, height: 1 })).toBeNull();
	});

	it("refuses a crop that runs past the frame", () => {
		expect(normalizeCaptureCropRegion({ x: 0.8, y: 0, width: 0.5, height: 1 })).toBeNull();
	});

	it("refuses sizes that record nothing", () => {
		expect(normalizeCaptureCropRegion({ x: 0.1, y: 0.1, width: 0, height: 0.5 })).toBeNull();
	});

	it("refuses values that are not numbers", () => {
		expect(
			normalizeCaptureCropRegion({ x: "0.1", y: 0.1, width: 0.5, height: 0.5 }),
		).toBeNull();
		expect(normalizeCaptureCropRegion({ x: Number.NaN, y: 0, width: 1, height: 1 })).toBeNull();
		expect(normalizeCaptureCropRegion(null)).toBeNull();
	});
});

describe("sameCaptureCropRegion", () => {
	const crop = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };

	it("reads an absent crop and a full-frame crop as the same nothing", () => {
		expect(sameCaptureCropRegion(null, undefined)).toBe(true);
		expect(sameCaptureCropRegion({ x: 0, y: 0, width: 1, height: 1 }, null)).toBe(true);
	});

	it("compares crops by their edges", () => {
		expect(sameCaptureCropRegion(crop, { ...crop })).toBe(true);
		expect(sameCaptureCropRegion(crop, { ...crop, width: 0.31 })).toBe(false);
		expect(sameCaptureCropRegion(crop, null)).toBe(false);
	});
});
