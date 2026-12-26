import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ToonFilter, toonFragmentGlsl, toonFragmentWgsl } from "./toonFilter";
import {
	LUMA_WEIGHTS,
	MAX_KUWAHARA_TAPS,
	PALETTE_DESATURATION,
	SEPIA_MATRIX,
	SKIN_HUE_CENTRE,
	SKIN_HUE_RAMP,
	SKIN_SATURATION_RAMP,
	SKIN_VALUE_RAMP,
	paletteLumaCap,
	paletteTint,
	resolveToonPlan,
	toonUniformValues,
} from "./toonShading";

const UNIFORM_NAMES = ["uGrade", "uOutline", "uFlatten", "uPosterise", "uPalette"];

const STAGES = ["uFlatten.x >= 1.0", "uPosterise >= 2.0", "uPalette > 0.0", "uOutline.y > 0.0"];

function stageOrder(source: string): number[] {
	return STAGES.map((stage) => source.indexOf(stage));
}

describe("toon shader backends", () => {
	it("declares the same uniforms in both languages", () => {
		for (const name of UNIFORM_NAMES) {
			expect(toonFragmentGlsl).toContain(name);
			expect(toonFragmentWgsl).toContain(name);
		}
	});

	it("carries the same numbers into both programs", () => {
		const shared = [
			...LUMA_WEIGHTS,
			...SEPIA_MATRIX.flat(),
			SKIN_HUE_CENTRE,
			...SKIN_HUE_RAMP,
			...SKIN_SATURATION_RAMP,
			...SKIN_VALUE_RAMP,
			// The palette look is built into both programs rather than sent as a uniform.
			...paletteTint(),
			paletteLumaCap(),
			PALETTE_DESATURATION,
		].map((value) => value.toFixed(5));
		for (const literal of shared) {
			expect(toonFragmentGlsl).toContain(literal);
			expect(toonFragmentWgsl).toContain(literal);
		}
		// The tap loop is unrolled to the same bound, which WebGL ES 3.0 insists on.
		expect(toonFragmentGlsl).toContain(`y <= ${MAX_KUWAHARA_TAPS}`);
		expect(toonFragmentWgsl).toContain(`y <= ${MAX_KUWAHARA_TAPS}`);
	});

	it("runs its stages in the same order and takes the same number of samples", () => {
		expect(stageOrder(toonFragmentGlsl).every((index) => index >= 0)).toBe(true);
		expect(stageOrder(toonFragmentWgsl).every((index) => index >= 0)).toBe(true);
		const ascending = (indexes: number[]) =>
			indexes.every((index, i) => i === 0 || index > indexes[i - 1]);
		expect(ascending(stageOrder(toonFragmentGlsl))).toBe(true);
		expect(ascending(stageOrder(toonFragmentWgsl))).toBe(true);
		const taps = (source: string) => source.split("sampleGraded(").length;
		expect(taps(toonFragmentGlsl)).toBe(taps(toonFragmentWgsl));
	});
});

describe("ToonFilter", () => {
	// Building a GL program makes Pixi probe a canvas for the precision it can compile
	// at; node has no DOM to hand it, and a missing context already means "mediump".
	beforeAll(() => {
		(globalThis as { document?: unknown }).document ??= {
			createElement: () => ({ getContext: () => null }),
		};
	});
	afterAll(() => {
		delete (globalThis as { document?: unknown }).document;
	});

	it("switches itself off while every stage is neutral", () => {
		expect(new ToonFilter().enabled).toBe(false);
		expect(new ToonFilter({ flatten: 0, levels: 1, outline: 0, palette: 0 }).enabled).toBe(
			false,
		);
		expect(new ToonFilter({ levels: 4 }).enabled).toBe(true);

		const filter = new ToonFilter({ outline: 0.5 });
		expect(filter.enabled).toBe(true);
		filter.setToon({});
		expect(filter.enabled).toBe(false);
	});

	it("writes the plan's uniforms through in one call", () => {
		const settings = {
			flatten: 0.75,
			levels: 5,
			outline: 0.6,
			outlineWidth: 0.25,
			outlineThreshold: 0.4,
			palette: 0.3,
			brightness: 1.1,
			contrast: 0.9,
			saturation: 1.3,
			temperature: -0.2,
			size: 320,
		};
		const expected = toonUniformValues(resolveToonPlan(settings));
		const uniforms = new ToonFilter(settings).resources.toonUniforms.uniforms;
		expect(Array.from(uniforms.uGrade as Float32Array)).toEqual(
			expected.grade.map((value) => Math.fround(value)),
		);
		expect(Array.from(uniforms.uOutline as Float32Array)).toEqual(
			expected.outline.map((value) => Math.fround(value)),
		);
		expect(Array.from(uniforms.uFlatten as Float32Array)).toEqual(
			expected.flatten.map((value) => Math.fround(value)),
		);
		expect(uniforms.uPosterise).toBe(expected.posterise);
		expect(uniforms.uPalette).toBe(expected.palette);
	});
});
