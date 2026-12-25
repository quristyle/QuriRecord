import type { Span } from "dnd-timeline";
import { describe, expect, it } from "vitest";
import {
	type ClipPresentation,
	getClipDisplaySpan,
	getEmbeddedCaptionSpan,
	getPlayheadDisplayTime,
	getRegionDisplaySpan,
	getTimeAtClipSeam,
	snapRegionSpan,
} from "./clipPresentation";

describe("clip presentation", () => {
	it.each([
		1, 10, 100,
	])("reserves a 24px seam without changing media spans at %s ms/px", (msPerPixel) => {
		const clips = [
			{ start: 0, end: 10000 },
			{ start: 10000, end: 20000 },
		];
		const left = getClipDisplaySpan(clips[0], clips, msPerPixel);
		const right = getClipDisplaySpan(clips[1], clips, msPerPixel);
		expect((right.start - left.end) / msPerPixel).toBe(24);
		expect(left.start).toBe(0);
		expect(right.end).toBe(20000);
		expect(clips[0].end).toBe(clips[1].start);
	});
	it("does not inset a single clip and leaves tiny clips visible", () => {
		const span = { start: 0, end: 10 };
		expect(getClipDisplaySpan(span, [span], 20)).toEqual(span);
		const tiny = getClipDisplaySpan(span, [span, { start: 10, end: 20 }], 20);
		expect(tiny.end - tiny.start).toBeGreaterThan(0);
	});
	it("clips caption previews to the owning filmstrip, excluding its gutter", () => {
		const clips = [
			{ span: { start: 0, end: 1000 }, displaySpan: { start: 0, end: 900 } },
			{ span: { start: 1000, end: 2000 }, displaySpan: { start: 1100, end: 2000 } },
		];
		expect(getEmbeddedCaptionSpan({ start: 800, end: 1000 }, clips)).toEqual({
			start: 720,
			end: 900,
		});
		expect(getEmbeddedCaptionSpan({ start: 1000, end: 1200 }, clips)).toEqual({
			start: 1100,
			end: 1280,
		});
		expect(getEmbeddedCaptionSpan({ start: 2100, end: 2200 }, clips)).toBeNull();
	});
});

const splitClips = [
	{ span: { start: 0, end: 1000 }, displaySpan: { start: 0, end: 900 } },
	{ span: { start: 1000, end: 2000 }, displaySpan: { start: 1100, end: 2000 } },
];
it("jumps the playhead across a split gutter at the cut", () => {
	expect(getPlayheadDisplayTime(500, splitClips)).toBe(450);
	expect(getPlayheadDisplayTime(999, splitClips)).toBeCloseTo(899.1);
	expect(getPlayheadDisplayTime(1000, splitClips)).toBe(1100);
	expect(getPlayheadDisplayTime(1001, splitClips)).toBeCloseTo(1100.9);
	expect(getPlayheadDisplayTime(2000, splitClips)).toBe(2000);
});
it("seeks to the cut from either side of a decorative gutter", () => {
	for (const time of [900, 950, 1000, 1050, 1100]) {
		expect(getTimeAtClipSeam(time, splitClips)).toBe(1000);
	}
	expect(getTimeAtClipSeam(700, splitClips)).toBeCloseTo(700 / 0.9);
	expect(getPlayheadDisplayTime(700, [])).toBe(700);
});
it("preserves authored empty timeline time", () => {
	const clips = [
		splitClips[0],
		{ span: { start: 1500, end: 2500 }, displaySpan: { start: 1600, end: 2500 } },
	];
	expect(getTimeAtClipSeam(1200, clips)).toBe(1200);
	expect(getPlayheadDisplayTime(1200, clips)).toBe(1200);
});

it("round-trips all media time without a frozen playhead at either side of the cut", () => {
	for (let time = 0; time <= 2000; time += 7) {
		expect(getTimeAtClipSeam(getPlayheadDisplayTime(time, splitClips), splitClips)).toBeCloseTo(
			time,
			8,
		);
	}
});

it("aligns effect endpoints with opposite sides of a zero-duration seam", () => {
	expect(getRegionDisplaySpan({ start: 500, end: 1000 }, splitClips)).toEqual({
		start: 450,
		end: 900,
	});
	expect(getRegionDisplaySpan({ start: 1000, end: 1500 }, splitClips)).toEqual({
		start: 1100,
		end: 1550,
	});
});
it.each([
	1, 10, 50,
])("soft-snaps within eight screen pixels at %s ms/px and releases outside", (msPerPixel) => {
	const clips = [
		{ start: 0, end: 10000 },
		{ start: 10000, end: 20000 },
	];
	const presentation = clips.map((span) => ({
		span,
		displaySpan: getClipDisplaySpan(span, clips, msPerPixel),
	}));
	const edge = presentation[0].displaySpan.end;
	const near = getTimeAtClipSeam(edge - 5 * msPerPixel, presentation);
	const far = getTimeAtClipSeam(edge - 12 * msPerPixel, presentation);
	expect(
		snapRegionSpan({ start: 1000, end: near }, [10000], presentation, msPerPixel, "end"),
	).toEqual({ start: 1000, end: 10000 });
	expect(
		snapRegionSpan({ start: 1000, end: far }, [10000], presentation, msPerPixel, "end").end,
	).toBe(far);
	const dragged = snapRegionSpan(
		{ start: near - 2000, end: near },
		[10000],
		presentation,
		msPerPixel,
	);
	expect(dragged).toEqual({ start: 8000, end: 10000 });
});
it("snaps to other block edges and preserves drag duration", () => {
	expect(snapRegionSpan({ start: 1510, end: 1810 }, [1500], [], 2)).toEqual({
		start: 1500,
		end: 1800,
	});
	expect(snapRegionSpan({ start: 1550, end: 1850 }, [1500], [], 2)).toEqual({
		start: 1550,
		end: 1850,
	});
});

/**
 * snapRegionSpan runs on every pointer move of a drag or a trim, once from the
 * item's own dnd monitor and once from the wrapper, so its cost per region edge
 * is felt directly as drag lag. The reference below is the shape it had before
 * the media-time pre-filter; the test pins both the identical results and the
 * win, and should be kept as a guard against reintroducing the full scan.
 */
function snapRegionSpanWithoutPrefilter(
	span: Span,
	targets: number[],
	clips: ClipPresentation[],
	msPerPixel: number,
	edge?: "start" | "end",
): Span {
	if (!(msPerPixel > 0)) return span;
	let best = 8 * msPerPixel;
	let delta = 0;
	for (const side of edge ? [edge] : (["start", "end"] as const)) {
		const position = getPlayheadDisplayTime(span[side], clips, side);
		for (const target of targets) {
			const distance = Math.abs(position - getPlayheadDisplayTime(target, clips, side));
			if (distance <= best) {
				best = distance;
				delta = target - span[side];
			}
		}
	}
	return edge
		? { ...span, [edge]: span[edge] + delta }
		: { start: span.start + delta, end: span.end + delta };
}

describe("snapRegionSpan cost", () => {
	const msPerPixel = 4;
	const clipSpans = Array.from({ length: 24 }, (_, index) => ({
		start: index * 5000,
		end: index * 5000 + 5000,
	}));
	const clips: ClipPresentation[] = clipSpans.map((span) => ({
		span,
		displaySpan: getClipDisplaySpan(span, clipSpans, msPerPixel),
	}));
	// Two edges per region, as Item builds them from every other block on the timeline.
	const targets = Array.from({ length: 160 }, (_, index) => index * 750 + 120);
	// Probes across the whole timeline: mostly far from a target, occasionally on one.
	const probes = Array.from({ length: 200 }, (_, index) => ({
		start: index * 600,
		end: index * 600 + 1800,
	}));

	it("agrees with the unfiltered scan everywhere", () => {
		for (const probe of probes) {
			expect(snapRegionSpan(probe, targets, clips, msPerPixel)).toEqual(
				snapRegionSpanWithoutPrefilter(probe, targets, clips, msPerPixel),
			);
			for (const edge of ["start", "end"] as const) {
				expect(snapRegionSpan(probe, targets, clips, msPerPixel, edge)).toEqual(
					snapRegionSpanWithoutPrefilter(probe, targets, clips, msPerPixel, edge),
				);
			}
		}
	});

	it("costs a fraction of the unfiltered scan", () => {
		const run = (fn: typeof snapRegionSpan) => {
			const started = performance.now();
			for (let pass = 0; pass < 40; pass++) {
				for (const probe of probes) fn(probe, targets, clips, msPerPixel);
			}
			return performance.now() - started;
		};
		// Warm both paths so the first one measured is not paying for JIT tiering.
		run(snapRegionSpan);
		run(snapRegionSpanWithoutPrefilter);
		const before = run(snapRegionSpanWithoutPrefilter);
		const after = run(snapRegionSpan);
		console.info(
			`snapRegionSpan: ${after.toFixed(1)}ms vs ${before.toFixed(1)}ms unfiltered (${(before / after).toFixed(1)}x)`,
		);
		expect(after).toBeLessThan(before * 0.5);
	});
});
