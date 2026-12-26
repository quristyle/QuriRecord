import { describe, expect, it } from "vitest";
import type { ClipRegion } from "./types";
import {
	addWebcamHiddenRange,
	normalizeWebcamHiddenRanges,
	projectWebcamHiddenRanges,
	removeWebcamHiddenRange,
	replaceWebcamHiddenRange,
	resolveWebcamHideSpanAtMs,
	retimeWebcamHiddenFragment,
	webcamHideSpanToSource,
} from "./webcamHiddenRanges";

const clip = (over: Partial<ClipRegion> & Pick<ClipRegion, "id">): ClipRegion => ({
	startMs: 0,
	endMs: 1000,
	speed: 1,
	...over,
});

describe("normalizeWebcamHiddenRanges", () => {
	it("drops a missing list and an empty one", () => {
		expect(normalizeWebcamHiddenRanges(undefined)).toBeUndefined();
		expect(normalizeWebcamHiddenRanges([])).toBeUndefined();
	});

	it("drops non-finite, zero-length and negative spans", () => {
		expect(
			normalizeWebcamHiddenRanges([
				{ startMs: Number.NaN, endMs: 100 },
				{ startMs: 0, endMs: Number.POSITIVE_INFINITY },
				{ startMs: 200, endMs: 200 },
				{ startMs: 500, endMs: 400 },
			]),
		).toBeUndefined();
	});

	it("sorts and merges overlapping and touching spans", () => {
		expect(
			normalizeWebcamHiddenRanges([
				{ startMs: 900, endMs: 1200 },
				{ startMs: 100, endMs: 400 },
				{ startMs: 300, endMs: 500 },
				{ startMs: 500, endMs: 600 },
			]),
		).toEqual([
			{ startMs: 100, endMs: 600 },
			{ startMs: 900, endMs: 1200 },
		]);
	});

	it("clamps a span that starts before the recording", () => {
		expect(normalizeWebcamHiddenRanges([{ startMs: -200, endMs: 300 }])).toEqual([
			{ startMs: 0, endMs: 300 },
		]);
	});
});

describe("hidden range edits", () => {
	it("adds, replaces and removes by index", () => {
		const ranges = addWebcamHiddenRange(undefined, { startMs: 400, endMs: 900 });
		expect(ranges).toEqual([{ startMs: 400, endMs: 900 }]);
		expect(addWebcamHiddenRange(ranges, { startMs: 0, endMs: 200 })).toEqual([
			{ startMs: 0, endMs: 200 },
			{ startMs: 400, endMs: 900 },
		]);
		expect(replaceWebcamHiddenRange(ranges, 0, { startMs: 100, endMs: 200 })).toEqual([
			{ startMs: 100, endMs: 200 },
		]);
		expect(removeWebcamHiddenRange(ranges, 0)).toBeUndefined();
	});

	it("merges a range dragged onto its neighbour", () => {
		const ranges = [
			{ startMs: 0, endMs: 500 },
			{ startMs: 900, endMs: 1200 },
		];
		expect(replaceWebcamHiddenRange(ranges, 1, { startMs: 400, endMs: 1200 })).toEqual([
			{ startMs: 0, endMs: 1200 },
		]);
	});
});

describe("projectWebcamHiddenRanges", () => {
	const clips = [
		clip({ id: "a", startMs: 0, endMs: 500, sourceStartMs: 1000 }),
		clip({ id: "b", startMs: 500, endMs: 1000, sourceStartMs: 3000 }),
	];

	it("places a range on the clip that plays its source time", () => {
		expect(
			projectWebcamHiddenRanges([{ startMs: 3100, endMs: 3200 }], clips).map(
				({ startMs, endMs, clip: owner }) => [owner.id, startMs, endMs],
			),
		).toEqual([["b", 600, 700]]);
	});

	it("cuts one range into a fragment per clip and drops trimmed-away parts", () => {
		const fragments = projectWebcamHiddenRanges([{ startMs: 1200, endMs: 3200 }], clips);
		expect(
			fragments.map(({ clip: owner, startMs, endMs }) => [owner.id, startMs, endMs]),
		).toEqual([
			["a", 200, 500],
			["b", 500, 700],
		]);
		expect(fragments.every(({ index }) => index === 0)).toBe(true);
	});

	it("keeps a range that no clip plays off the lane", () => {
		expect(projectWebcamHiddenRanges([{ startMs: 2000, endMs: 2500 }], clips)).toEqual([]);
		expect(projectWebcamHiddenRanges(undefined, clips)).toEqual([]);
	});

	it("follows a sped-up clip", () => {
		const fast = [clip({ id: "f", startMs: 0, endMs: 500, sourceStartMs: 0, speed: 2 })];
		expect(
			projectWebcamHiddenRanges([{ startMs: 200, endMs: 600 }], fast).map(
				({ startMs, endMs }) => [startMs, endMs],
			),
		).toEqual([[100, 300]]);
	});
});

describe("adding a span on the timeline", () => {
	const clips = [
		clip({ id: "a", startMs: 0, endMs: 500, sourceStartMs: 1000 }),
		clip({ id: "b", startMs: 500, endMs: 1000, sourceStartMs: 3000 }),
	];

	it("clamps the new span to the clip it starts in", () => {
		expect(resolveWebcamHideSpanAtMs(400, clips, 1000)).toEqual({ start: 400, end: 500 });
		expect(resolveWebcamHideSpanAtMs(600, clips, 1000)).toEqual({ start: 600, end: 1000 });
	});

	it("refuses a span with no room left", () => {
		expect(resolveWebcamHideSpanAtMs(950, clips, 1000)).toBeNull();
		expect(resolveWebcamHideSpanAtMs(0, clips, 0)).toBeNull();
	});

	it("reads the new span back as source time", () => {
		expect(webcamHideSpanToSource({ start: 600, end: 700 }, clips)).toEqual({
			startMs: 3100,
			endMs: 3200,
		});
		expect(webcamHideSpanToSource({ start: 100, end: 200 }, [])).toEqual({
			startMs: 100,
			endMs: 200,
		});
	});
});

describe("retimeWebcamHiddenFragment", () => {
	const clips = [
		clip({ id: "a", startMs: 0, endMs: 500, sourceStartMs: 1000 }),
		clip({ id: "b", startMs: 500, endMs: 1000, sourceStartMs: 3000 }),
	];

	it("maps a moved fragment back to source time", () => {
		const [fragment] = projectWebcamHiddenRanges([{ startMs: 1100, endMs: 1300 }], clips);
		expect(retimeWebcamHiddenFragment(fragment, { start: 200, end: 400 })).toEqual({
			startMs: 1200,
			endMs: 1400,
		});
	});

	it("leaves the far side of a cut range alone", () => {
		const [first] = projectWebcamHiddenRanges([{ startMs: 1200, endMs: 3200 }], clips);
		expect(retimeWebcamHiddenFragment(first, { start: 300, end: 500 })).toEqual({
			startMs: 1300,
			endMs: 3200,
		});
	});

	it("never produces an inverted range", () => {
		const [fragment] = projectWebcamHiddenRanges([{ startMs: 1100, endMs: 1300 }], clips);
		expect(
			retimeWebcamHiddenFragment(fragment, { start: 400, end: 150 }).endMs,
		).toBeGreaterThan(retimeWebcamHiddenFragment(fragment, { start: 400, end: 150 }).startMs);
	});
});
