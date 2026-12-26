import { describe, expect, it } from "vitest";
import {
	WEBCAM_COLOR_GRADE_RANGE,
	getWebcamColorGradeFilter,
} from "@/components/video-editor/webcamColorGrade";
import {
	LUMA_WEIGHTS,
	MAX_KUWAHARA_TAPS,
	MAX_POSTERISE_LEVELS,
	MAX_TEMPERATURE_TINT,
	MIN_OUTLINE_SOFTNESS,
	MIN_OUTLINE_THRESHOLD,
	MIN_POSTERISE_LEVELS,
	REFERENCE_WEBCAM_SIZE,
	SEPIA_MATRIX,
	type Rgb,
	type ToonGrade,
	type ToonSettings,
	applyColorGrade,
	applyPalette,
	hueOf,
	luma,
	outlineEdge,
	paletteLumaCap,
	paletteTint,
	posteriseLuma,
	resolveToonPlan,
	skinWeight,
	temperatureTint,
	toonUniformValues,
} from "./toonShading";

const NEUTRAL: ToonGrade = { brightness: 1, contrast: 1, saturation: 1, temperature: 0 };

function clampRgb(rgb: number[]): [number, number, number] {
	const [r, g, b] = rgb.map((value) => Math.min(1, Math.max(0, value)));
	return [r, g, b];
}

// The CSS/SVG definitions of the filter functions webcamColorGrade emits, written out
// so the shader grade is checked against the spec rather than against itself.
function cssSaturate(rgb: Rgb, amount: number): [number, number, number] {
	const [lr, lg, lb] = LUMA_WEIGHTS;
	const [r, g, b] = rgb;
	return clampRgb([
		(lr + (1 - lr) * amount) * r + (lg - lg * amount) * g + (lb - lb * amount) * b,
		(lr - lr * amount) * r + (lg + (1 - lg) * amount) * g + (lb - lb * amount) * b,
		(lr - lr * amount) * r + (lg - lg * amount) * g + (lb + (1 - lb) * amount) * b,
	]);
}

function cssSepia(rgb: Rgb, amount: number): [number, number, number] {
	return clampRgb(
		SEPIA_MATRIX.map((row, channel) => {
			const full = row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2];
			return rgb[channel] + (full - rgb[channel]) * amount;
		}),
	);
}

function applyCssFilter(rgb: Rgb, filter: string): [number, number, number] {
	let c: [number, number, number] = [rgb[0], rgb[1], rgb[2]];
	if (filter === "none") return c;
	for (const match of filter.matchAll(/([a-z]+)\(([-\d.]+)\)/g)) {
		const amount = Number(match[2]);
		if (match[1] === "brightness") c = clampRgb(c.map((value) => value * amount));
		else if (match[1] === "contrast")
			c = clampRgb(c.map((value) => (value - 0.5) * amount + 0.5));
		else if (match[1] === "saturate") c = cssSaturate(c, amount);
		else if (match[1] === "sepia") c = cssSepia(c, amount);
		else if (match[1] === "invert")
			c = clampRgb(c.map((value) => amount + value * (1 - 2 * amount)));
		else throw new Error(`unhandled CSS filter function: ${match[1]}`);
	}
	return c;
}

function uniformNumbers(settings: ToonSettings): number[] {
	const values = toonUniformValues(resolveToonPlan(settings));
	return [
		...values.grade,
		...values.outline,
		...values.flatten,
		values.posterise,
		values.palette,
	];
}

describe("toon colour grade", () => {
	it("leaves pixels alone at the neutral slider values", () => {
		for (const rgb of [
			[0, 0, 0],
			[0.2, 0.5, 0.9],
			[1, 1, 1],
		] as Rgb[]) {
			const graded = applyColorGrade(rgb, NEUTRAL);
			for (let i = 0; i < 3; i++) expect(graded[i]).toBeCloseTo(rgb[i], 10);
		}
		expect(resolveToonPlan({ ...NEUTRAL }).neutral).toBe(true);
		expect(getWebcamColorGradeFilter(NEUTRAL)).toBe("none");
	});

	it("multiplies for brightness and pivots on mid grey for contrast, as CSS does", () => {
		const only = (grade: Partial<ToonGrade>) =>
			applyColorGrade([0.4, 0.4, 0.4], { ...NEUTRAL, ...grade });
		expect(only({ brightness: 1.5 })[0]).toBeCloseTo(0.6, 6);
		expect(only({ brightness: 0.5 })[0]).toBeCloseTo(0.2, 6);
		expect(only({ contrast: 1.5 })[0]).toBeCloseTo(0.35, 6);
		expect(only({ contrast: 0.5 })[0]).toBeCloseTo(0.45, 6);
		// Each CSS filter primitive clamps its own output, so blown highlights stay blown.
		expect(applyColorGrade([0.9, 0.9, 0.9], { ...NEUTRAL, brightness: 1.5 })[0]).toBe(1);
	});

	it("matches the CSS saturate matrix across the slider range", () => {
		const rgb: Rgb = [0.8, 0.45, 0.3];
		for (const saturation of [0, 0.5, 1, 2]) {
			const graded = applyColorGrade(rgb, { ...NEUTRAL, saturation });
			const expected = cssSaturate(rgb, saturation);
			for (let i = 0; i < 3; i++) expect(graded[i]).toBeCloseTo(expected[i], 6);
		}
		// Fully desaturated is flat luma in every channel.
		const grey = applyColorGrade([1, 0, 0], { ...NEUTRAL, saturation: 0 });
		expect(grey[0]).toBeCloseTo(LUMA_WEIGHTS[0], 6);
		expect(grey[0]).toBeCloseTo(grey[2], 6);
	});

	it("gives the same pixel as the CSS filter the ungraded webcam uses", () => {
		const pixels: Rgb[] = [
			[0.9, 0.72, 0.6],
			[0.2, 0.35, 0.5],
			[0.05, 0.05, 0.05],
			[1, 1, 1],
		];
		const grades: ToonGrade[] = [
			{ brightness: 1.2, contrast: 1, saturation: 1, temperature: 0 },
			{ brightness: 1, contrast: 1.4, saturation: 1, temperature: 0 },
			{ brightness: 1, contrast: 1, saturation: 1.6, temperature: 0 },
			{ brightness: 1, contrast: 1, saturation: 1, temperature: 100 },
			{ brightness: 1, contrast: 1, saturation: 1, temperature: -100 },
			{ brightness: 0.8, contrast: 1.2, saturation: 0.6, temperature: 50 },
			{ brightness: 1.1, contrast: 0.9, saturation: 1.5, temperature: -40 },
		];
		for (const grade of grades) {
			const filter = getWebcamColorGradeFilter(grade);
			for (const pixel of pixels) {
				const shader = applyColorGrade(pixel, grade);
				const css = applyCssFilter(pixel, filter);
				for (let i = 0; i < 3; i++) expect(shader[i]).toBeCloseTo(css[i], 5);
			}
		}
	});

	it("reads the temperature slider in the same units as the CSS tint", () => {
		expect(temperatureTint(0)).toBe(0);
		expect(temperatureTint(100)).toBeCloseTo(MAX_TEMPERATURE_TINT, 10);
		expect(temperatureTint(-100)).toBeCloseTo(-MAX_TEMPERATURE_TINT, 10);
		expect(temperatureTint(1000)).toBeCloseTo(MAX_TEMPERATURE_TINT, 10);
		// The blend the CSS path mixes in has to be the one the uniform carries.
		expect(getWebcamColorGradeFilter({ temperature: 100 })).toContain(
			`sepia(${MAX_TEMPERATURE_TINT})`,
		);
		const warm = applyColorGrade([0.5, 0.5, 0.5], { ...NEUTRAL, temperature: 100 });
		const cool = applyColorGrade([0.5, 0.5, 0.5], { ...NEUTRAL, temperature: -100 });
		expect(warm[0]).toBeGreaterThan(warm[2]);
		expect(cool[2]).toBeGreaterThan(cool[0]);
	});

	it("treats NaN sliders and NaN pixels as neutral rather than spreading them", () => {
		const graded = applyColorGrade([Number.NaN, 0.5, 0.5], {
			brightness: Number.NaN,
			contrast: Number.POSITIVE_INFINITY,
			saturation: Number.NaN,
			temperature: Number.NaN,
		});
		for (const channel of graded) expect(Number.isFinite(channel)).toBe(true);
		expect(graded[1]).toBeCloseTo(0.5, 6);
	});
});

describe("toon posterise", () => {
	it("passes luma through below the smallest usable step count", () => {
		for (const levels of [Number.NaN, -3, 0, 1]) {
			expect(posteriseLuma(0.37, levels)).toBeCloseTo(0.37, 6);
		}
		expect(MIN_POSTERISE_LEVELS).toBe(2);
	});

	it("produces exactly as many distinct bands as the step count asks for", () => {
		const sweep = Array.from({ length: 101 }, (_, i) => i / 100);
		for (let levels = MIN_POSTERISE_LEVELS; levels <= MAX_POSTERISE_LEVELS; levels++) {
			const bands = new Set(sweep.map((value) => posteriseLuma(value, levels)));
			expect(bands.size).toBe(levels);
			// Keeping the endpoints means highlights and shadows do not drift.
			expect(posteriseLuma(0, levels)).toBe(0);
			expect(posteriseLuma(1, levels)).toBe(1);
		}
	});

	it("clamps past the top step count and clamps out-of-range luma", () => {
		const sweep = Array.from({ length: 101 }, (_, i) => i / 100);
		const capped = sweep.map((value) => posteriseLuma(value, 999));
		expect(new Set(capped).size).toBe(MAX_POSTERISE_LEVELS);
		expect(posteriseLuma(5, 4)).toBe(1);
		expect(posteriseLuma(-5, 4)).toBe(0);
		expect(posteriseLuma(Number.NaN, 4)).toBe(0);
	});
});

describe("toon palette", () => {
	const SKIN: Rgb = [0.9, 0.72, 0.6];
	// Skin under cool light has blue just above green, which puts its hue below red.
	const COOL_SKIN: Rgb = [0.75, 0.6, 0.62];
	const BRIGHT_SKIN: Rgb = [0.97, 0.88, 0.82];

	it("normalises the tint so it can carry a pixel's own brightness", () => {
		const tint = paletteTint();
		expect(luma(tint)).toBeCloseTo(1, 6);
		expect(tint[0]).toBeGreaterThan(tint[1]);
		expect(tint[1]).toBeGreaterThan(tint[2]);
		// Past the cap the brightest channel would clip and the tint would wash out.
		expect(paletteLumaCap() * Math.max(...tint)).toBeCloseTo(1, 6);
	});

	it("counts skin on both sides of red, and nothing else", () => {
		expect(skinWeight(SKIN)).toBeCloseTo(1, 6);
		expect(skinWeight(BRIGHT_SKIN)).toBeCloseTo(1, 6);
		expect(skinWeight(COOL_SKIN)).toBeGreaterThan(0.4);
		for (const other of [
			[0.2, 0.35, 0.6],
			[0.5, 0.5, 0.5],
			[0.3, 0.6, 0.25],
			[0.02, 0.015, 0.01],
		] as Rgb[]) {
			expect(skinWeight(other)).toBeCloseTo(0, 6);
		}
	});

	it("turns skin unmistakably yellow at full strength and leaves it alone at zero", () => {
		expect(applyPalette(SKIN, 0)).toEqual([SKIN[0], SKIN[1], SKIN[2]]);
		const tinted = applyPalette(SKIN, 1);
		// Blue is what a yellow cartoon takes out of skin.
		expect(SKIN[2] - tinted[2]).toBeGreaterThan(0.25);
		const shift = Math.abs(hueOf(tinted) - hueOf(SKIN));
		expect(shift).toBeGreaterThan(0.04);
		expect(hueOf(tinted)).toBeCloseTo(hueOf(paletteTint()), 2);
		// Half strength lands between the two, so the setting reads as a dial.
		const half = applyPalette(SKIN, 0.5);
		expect(half[2]).toBeGreaterThan(tinted[2]);
		expect(half[2]).toBeLessThan(SKIN[2]);
	});

	it("keeps a bright face yellow instead of letting it clip back to white", () => {
		const tinted = applyPalette(BRIGHT_SKIN, 1);
		expect(Math.max(...tinted)).toBeLessThanOrEqual(1);
		expect(tinted[0] - tinted[2]).toBeGreaterThan(0.5);
	});
});

describe("toon plan", () => {
	it("is neutral with no settings, and stops being neutral for any single stage", () => {
		expect(resolveToonPlan().neutral).toBe(true);
		expect(resolveToonPlan({}).neutral).toBe(true);
		const stages: ToonSettings[] = [
			{ flatten: 0.5 },
			{ levels: 4 },
			{ outline: 0.4 },
			{ palette: 0.6 },
			{ brightness: 1.1 },
			{ contrast: 0.9 },
			{ saturation: 1.2 },
			{ temperature: -30 },
		];
		for (const stage of stages) {
			expect(resolveToonPlan(stage).neutral).toBe(false);
		}
		// A slider that is set but says "off" is still neutral.
		expect(resolveToonPlan({ flatten: 0, levels: 1, outline: 0, palette: 0 }).neutral).toBe(
			true,
		);
	});

	it("keeps the look the same size on bigger pictures by widening the tap step", () => {
		const reference = resolveToonPlan({ flatten: 1, size: REFERENCE_WEBCAM_SIZE });
		const large = resolveToonPlan({ flatten: 1, size: REFERENCE_WEBCAM_SIZE * 4 });
		const small = resolveToonPlan({ flatten: 1, size: REFERENCE_WEBCAM_SIZE / 4 });
		const span = (plan: typeof reference) => plan.flattenTaps * plan.flattenStep;
		expect(span(large)).toBeCloseTo(span(reference) * 4, 6);
		expect(span(small)).toBeCloseTo(span(reference) / 4, 6);
		expect(large.outlineWidth).toBeCloseTo(reference.outlineWidth * 4, 6);
	});

	it("never asks the shader for more taps than its unrolled loop has", () => {
		for (const size of [32, 240, 480, 1080, 4096]) {
			for (const flatten of [0.01, 0.25, 0.5, 1]) {
				const plan = resolveToonPlan({ flatten, size });
				expect(plan.flattenTaps).toBeLessThanOrEqual(MAX_KUWAHARA_TAPS);
				expect(plan.flattenTaps).toBeGreaterThanOrEqual(1);
				expect(Number.isInteger(plan.flattenTaps)).toBe(true);
				// Taps must not reach further than the radius the settings asked for.
				expect(plan.flattenStep).toBeGreaterThan(0);
			}
		}
		expect(resolveToonPlan({ flatten: 0 }).flattenTaps).toBe(0);
		expect(resolveToonPlan({ flatten: 0 }).flattenStep).toBe(0);
	});

	it("always leaves the outline threshold a soft ramp", () => {
		for (const outlineThreshold of [0, 0.5, 1]) {
			const plan = resolveToonPlan({ outline: 1, outlineThreshold });
			expect(plan.outlineSoftness).toBeGreaterThanOrEqual(MIN_OUTLINE_SOFTNESS);
			expect(plan.outlineThreshold - plan.outlineSoftness).toBeLessThan(
				plan.outlineThreshold,
			);
		}
	});

	it("draws lines at the gradients a real webcam frame actually produces", () => {
		// Measured in the app: edges on a 320px webcam frame sit near this magnitude,
		// an order of magnitude below the hard black-to-white edge the Sobel maxes at.
		const MEASURED_EDGE = 0.09;
		const at = (outlineThreshold?: number) =>
			outlineEdge(MEASURED_EDGE, resolveToonPlan({ outline: 1, outlineThreshold }));
		expect(at()).toBeGreaterThan(0.9);
		expect(at(0.5)).toBeGreaterThan(0.5);
		expect(at(0)).toBeCloseTo(1, 6);
		// Only the very top of the slider turns lines off.
		expect(at(1)).toBeCloseTo(0, 6);
		const flat = 0.01;
		expect(outlineEdge(flat, resolveToonPlan({ outline: 1 }))).toBeCloseTo(0, 6);
	});

	it("spends the threshold slider on the band that changes the picture", () => {
		const steps = Array.from({ length: 21 }, (_, i) => i / 20);
		const thresholds = steps.map(
			(outlineThreshold) => resolveToonPlan({ outlineThreshold }).outlineThreshold,
		);
		for (let i = 1; i < thresholds.length; i++) {
			expect(thresholds[i]).toBeGreaterThan(thresholds[i - 1]);
		}
		expect(thresholds[0]).toBeCloseTo(MIN_OUTLINE_THRESHOLD, 6);
		// Most of the travel stays inside the band where lines appear and disappear.
		const inBand = thresholds.filter((value) => value <= 0.12).length;
		expect(inBand).toBeGreaterThan(thresholds.length * 0.5);
		// The default has to be a setting that shows lines.
		expect(resolveToonPlan({}).outlineThreshold).toBeLessThan(0.08);
		expect(resolveToonPlan({}).outlineThreshold).toBeGreaterThan(0.02);
	});

	it("clamps junk settings into usable uniforms instead of passing them on", () => {
		const junk: ToonSettings = {
			flatten: Number.NaN,
			levels: Number.POSITIVE_INFINITY,
			outline: 12,
			outlineWidth: -4,
			outlineThreshold: Number.NaN,
			palette: Number.NEGATIVE_INFINITY,
			brightness: Number.NaN,
			contrast: -9,
			saturation: 99,
			temperature: Number.NaN,
			size: Number.NaN,
		};
		const plan = resolveToonPlan(junk);
		for (const value of uniformNumbers(junk)) {
			expect(Number.isFinite(value)).toBe(true);
		}
		expect(plan.levels).toBeLessThanOrEqual(MAX_POSTERISE_LEVELS);
		expect(plan.outlineStrength).toBe(1);
		expect(plan.palette).toBe(0);
		// Junk lands on the neutral value or the edge of the CSS path's own range.
		expect(plan.grade.brightness).toBe(1);
		expect(plan.grade.contrast).toBe(WEBCAM_COLOR_GRADE_RANGE.contrast.min);
		expect(plan.grade.saturation).toBe(WEBCAM_COLOR_GRADE_RANGE.saturation.max);
		expect(plan.grade.temperature).toBe(0);
		expect(plan.flattenTaps).toBe(0);
	});

	it("lays the uniform payload out the way the shader reads it", () => {
		const values = toonUniformValues(
			resolveToonPlan({
				brightness: 1.1,
				contrast: 1.2,
				saturation: 0.8,
				temperature: 50,
				levels: 5,
				palette: 0.25,
			}),
		);
		// The fourth slot is the sepia tint, already worked out off the shader.
		expect(values.grade).toEqual([1.1, 1.2, 0.8, temperatureTint(50)]);
		expect(values.posterise).toBe(5);
		expect(values.palette).toBe(0.25);
		expect(values.flatten).toEqual([0, 0]);
	});
});
