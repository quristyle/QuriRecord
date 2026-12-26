import { describe, expect, it } from "vitest";
import { distributeAnnotationSpans, splitMultiAnnotationText } from "./multiAnnotationText";

describe("splitMultiAnnotationText", () => {
	it("splits on newlines of every flavour", () => {
		expect(splitMultiAnnotationText("one\ntwo\r\nthree\rfour", "newline")).toEqual([
			"one",
			"two",
			"three",
			"four",
		]);
	});

	it("splits on both the ASCII and the CJK full stop", () => {
		expect(splitMultiAnnotationText("첫째. 둘째。셋째", "period")).toEqual([
			"첫째",
			"둘째",
			"셋째",
		]);
	});

	it("treats a run of full stops as one separator", () => {
		expect(splitMultiAnnotationText("wait... then go.", "period")).toEqual(["wait", "then go"]);
	});

	it("splits on pipes", () => {
		expect(splitMultiAnnotationText("a | b|c", "pipe")).toEqual(["a", "b", "c"]);
	});

	it("drops blank pieces and trims the rest", () => {
		expect(splitMultiAnnotationText("  a  \n\n\n  b  \n", "newline")).toEqual(["a", "b"]);
	});

	it("keeps a separator that is not the chosen one", () => {
		expect(splitMultiAnnotationText("a.b|c", "pipe")).toEqual(["a.b", "c"]);
	});

	it("returns nothing for empty or blank input", () => {
		expect(splitMultiAnnotationText("", "newline")).toEqual([]);
		expect(splitMultiAnnotationText("   \n  \n", "newline")).toEqual([]);
	});

	it("returns a single piece when no separator is present", () => {
		expect(splitMultiAnnotationText("just one", "pipe")).toEqual(["just one"]);
	});
});

describe("distributeAnnotationSpans", () => {
	it("tiles the timeline with equal parts", () => {
		expect(distributeAnnotationSpans(4, 8000)).toEqual([
			{ startMs: 0, endMs: 2000 },
			{ startMs: 2000, endMs: 4000 },
			{ startMs: 4000, endMs: 6000 },
			{ startMs: 6000, endMs: 8000 },
		]);
	});

	it("leaves no gap and no overlap when the division is uneven", () => {
		const spans = distributeAnnotationSpans(3, 10_000);
		expect(spans[0].startMs).toBe(0);
		expect(spans.at(-1)?.endMs).toBe(10_000);
		for (let i = 1; i < spans.length; i++) {
			expect(spans[i].startMs).toBe(spans[i - 1].endMs);
		}
	});

	it("gives every piece a non-zero length", () => {
		for (const span of distributeAnnotationSpans(5, 3)) {
			expect(span.endMs).toBeGreaterThan(span.startMs);
			expect(span.endMs).toBeLessThanOrEqual(3);
		}
	});

	it("never runs past the timeline", () => {
		for (const span of distributeAnnotationSpans(7, 1234)) {
			expect(span.startMs).toBeGreaterThanOrEqual(0);
			expect(span.endMs).toBeLessThanOrEqual(1234);
		}
	});

	it("returns nothing for a count or duration that cannot be used", () => {
		expect(distributeAnnotationSpans(0, 1000)).toEqual([]);
		expect(distributeAnnotationSpans(3, 0)).toEqual([]);
		expect(distributeAnnotationSpans(3, Number.NaN)).toEqual([]);
		expect(distributeAnnotationSpans(Number.POSITIVE_INFINITY, 1000)).toEqual([]);
	});
});
