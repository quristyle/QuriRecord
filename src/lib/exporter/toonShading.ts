import {
	NEUTRAL_WEBCAM_COLOR_GRADE,
	WEBCAM_COLOR_GRADE_RANGE,
	type WebcamColorGrade,
} from "@/components/video-editor/webcamColorGrade";

/** Pixel size the flatten radius and outline width are authored against. */
export const REFERENCE_WEBCAM_SIZE = 480;

/** Compile-time loop bound: one Kuwahara quadrant is (MAX_KUWAHARA_TAPS + 1)^2 samples. */
export const MAX_KUWAHARA_TAPS = 4;

/** Widest flatten radius in texels at the reference size; bigger webcams widen the tap step. */
export const MAX_FLATTEN_RADIUS = 4;

export const MIN_POSTERISE_LEVELS = 2;
export const MAX_POSTERISE_LEVELS = 8;

/**
 * The constants CSS `saturate()` mixes toward (SVG feColorMatrix saturate), so the
 * shader grade and the CSS grade land on the same pixel. Every stage reuses them.
 */
export const LUMA_WEIGHTS: readonly [number, number, number] = [0.213, 0.715, 0.072];

/** The sepia blend a full warm or cool slider mixes in, as webcamColorGrade's CSS does. */
export const MAX_TEMPERATURE_TINT = 0.3;

/** The CSS `sepia()` matrix at full strength; the filter blends toward it. */
export const SEPIA_MATRIX: readonly [Rgb, Rgb, Rgb] = [
	[0.393, 0.769, 0.189],
	[0.349, 0.686, 0.168],
	[0.272, 0.534, 0.131],
];

export const MIN_OUTLINE_WIDTH = 0.5;
export const MAX_OUTLINE_WIDTH = 2.5;
/**
 * Sobel magnitudes on a real webcam frame sit near 0.1, not near 1, so the band that
 * decides anything is the bottom of the scale. The slider is curved into it: most of
 * its travel lands between "every edge" and "only the strong ones", and only the very
 * top turns lines off.
 */
export const MIN_OUTLINE_THRESHOLD = 0.01;
export const MAX_OUTLINE_THRESHOLD = 0.25;
export const OUTLINE_THRESHOLD_CURVE = 2;
/** Where the slider sits when nothing is asked for: lines, not a blank picture. */
export const DEFAULT_OUTLINE_THRESHOLD = 0.4;
/** A ramp either side of the threshold is what stops lines flickering between frames. */
export const OUTLINE_SOFTNESS_RATIO = 0.35;
export const MIN_OUTLINE_SOFTNESS = 0.01;

/** Flat cartoon yellow the palette stage pulls skin toward, before luma normalisation. */
export const PALETTE_YELLOW: readonly [number, number, number] = [1, 0.8, 0.22];
/** How far the tinted pixel is pulled back toward its own flat grey. */
export const PALETTE_DESATURATION = 0.15;

/** Middle of the skin hue band in turns, about 20 degrees. */
export const SKIN_HUE_CENTRE = 0.055;
/**
 * Distance from that centre, the short way round the circle, that is still fully skin
 * and where it falls to nothing. Measuring the short way matters: skin with a cool
 * cast has blue just above green, which puts its hue below red rather than above it.
 */
export const SKIN_HUE_RAMP: readonly [number, number] = [0.06, 0.1];
/** Saturation and value ramps that keep greys, shadows and backgrounds out of the band. */
export const SKIN_SATURATION_RAMP: readonly [number, number] = [0.03, 0.09];
export const SKIN_VALUE_RAMP: readonly [number, number] = [0.04, 0.12];

export type Rgb = readonly [number, number, number];

/**
 * The same four sliders the ungraded webcam hands to CSS. When the toon pass is on
 * the grade has to happen here instead, so both paths read one definition.
 */
export type ToonGrade = WebcamColorGrade;

export interface ToonSettings extends Partial<ToonGrade> {
	/** Kuwahara flattening, 0 off to 1 widest. */
	flatten?: number;
	/** Luma bands; below MIN_POSTERISE_LEVELS the stage is off. */
	levels?: number;
	/** Outline darkness, 0 off to 1 black. */
	outline?: number;
	/** Outline thickness, 0 thinnest to 1 thickest. */
	outlineWidth?: number;
	/** Gradient magnitude a line starts at, 0 most lines to 1 fewest. */
	outlineThreshold?: number;
	/** Skin-toward-yellow palette, 0 off to 1 full. */
	palette?: number;
	/** Shorter side of the webcam picture in pixels; scales radius and line width. */
	size?: number;
}

export interface ToonPlan {
	grade: ToonGrade;
	/** Samples per quadrant axis, 0 when flattening is off. */
	flattenTaps: number;
	/** Texels between taps. */
	flattenStep: number;
	/** 0 when posterising is off, else MIN..MAX_POSTERISE_LEVELS. */
	levels: number;
	outlineWidth: number;
	outlineStrength: number;
	outlineThreshold: number;
	outlineSoftness: number;
	palette: number;
	/** True when every stage is a no-op, so the filter can switch itself off. */
	neutral: boolean;
}

export interface ToonUniformValues {
	/** brightness, contrast, saturation, signed sepia tint. */
	grade: [number, number, number, number];
	/** width in texels, darkness, threshold, softness. */
	outline: [number, number, number, number];
	/** taps, step in texels. */
	flatten: [number, number];
	posterise: number;
	palette: number;
}

function finite(value: number | undefined, fallback: number): number {
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, low: number, high: number): number {
	return Math.min(high, Math.max(low, value));
}

function clamped(value: number | undefined, low: number, high: number, fallback: number): number {
	return clamp(finite(value, fallback), low, high);
}

function inRange(value: number | undefined, channel: keyof ToonGrade): number {
	const { min, max } = WEBCAM_COLOR_GRADE_RANGE[channel];
	return clamped(value, min, max, NEUTRAL_WEBCAM_COLOR_GRADE[channel]);
}

export function luma(rgb: Rgb): number {
	return rgb[0] * LUMA_WEIGHTS[0] + rgb[1] * LUMA_WEIGHTS[1] + rgb[2] * LUMA_WEIGHTS[2];
}

/** Signed sepia blend for a temperature slider: positive warm, negative cool. */
export function temperatureTint(temperature: number): number {
	const { min, max } = WEBCAM_COLOR_GRADE_RANGE.temperature;
	return (clamp(finite(temperature, 0), min, max) / max) * MAX_TEMPERATURE_TINT;
}

function saturateRgb(rgb: Rgb, amount: number): [number, number, number] {
	const grey = luma(rgb);
	return [
		clamp(grey + (rgb[0] - grey) * amount, 0, 1),
		clamp(grey + (rgb[1] - grey) * amount, 0, 1),
		clamp(grey + (rgb[2] - grey) * amount, 0, 1),
	];
}

function sepiaRgb(rgb: Rgb, amount: number): [number, number, number] {
	// sepia(a) is the identity blended toward the full matrix, which is linear in rgb.
	const blended = SEPIA_MATRIX.map((row, channel) => {
		const full = row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2];
		return clamp(rgb[channel] + (full - rgb[channel]) * amount, 0, 1);
	});
	return [blended[0], blended[1], blended[2]];
}

/**
 * The same arithmetic as the CSS filter list webcamColorGrade builds, in the same
 * order. Each stage clamps, as a CSS filter primitive does, so a blown highlight
 * does not come back when the next stage pulls the value down.
 */
export function applyColorGrade(rgb: Rgb, grade: ToonGrade): [number, number, number] {
	const brightness = finite(grade.brightness, 1);
	const contrast = finite(grade.contrast, 1);
	const saturation = finite(grade.saturation, 1);
	const tint = temperatureTint(grade.temperature);
	const lifted = rgb.map((c) => clamp(finite(c, 0) * brightness, 0, 1)) as [
		number,
		number,
		number,
	];
	const stretched = lifted.map((c) => clamp((c - 0.5) * contrast + 0.5, 0, 1)) as [
		number,
		number,
		number,
	];
	let graded = saturateRgb(stretched, saturation);
	if (tint !== 0) {
		// Warm is a sepia blend; cool is that blend inverted around white, and the
		// extra saturate gives back the chroma the blend takes away.
		const warm = tint > 0;
		const flipped: Rgb = warm ? graded : [1 - graded[0], 1 - graded[1], 1 - graded[2]];
		const blended = sepiaRgb(flipped, Math.abs(tint));
		graded = warm ? blended : [1 - blended[0], 1 - blended[1], 1 - blended[2]];
		graded = saturateRgb(graded, 1 + Math.abs(tint));
	}
	return graded;
}

/** Snaps luma to the nearest band. Endpoints stay put, so black and white survive. */
export function posteriseLuma(value: number, levels: number): number {
	const steps = Math.round(finite(levels, 0));
	const clampedValue = clamp(finite(value, 0), 0, 1);
	if (steps < MIN_POSTERISE_LEVELS) return clampedValue;
	const bands = Math.min(steps, MAX_POSTERISE_LEVELS) - 1;
	return Math.round(clampedValue * bands) / bands;
}

/** The yellow scaled so multiplying it by a pixel's luma keeps that pixel's brightness. */
export function paletteTint(): [number, number, number] {
	const tintLuma = luma(PALETTE_YELLOW);
	return [
		PALETTE_YELLOW[0] / tintLuma,
		PALETTE_YELLOW[1] / tintLuma,
		PALETTE_YELLOW[2] / tintLuma,
	];
}

/**
 * The brightest a tinted pixel may be before its strongest channel would clip. Clipping
 * instead of capping is what turns a bright face white again rather than yellow.
 */
export function paletteLumaCap(): number {
	return 1 / Math.max(...paletteTint());
}

function smoothstep(edge0: number, edge1: number, value: number): number {
	const t = clamp((value - edge0) / Math.max(edge1 - edge0, 1e-6), 0, 1);
	return t * t * (3 - 2 * t);
}

function fract(value: number): number {
	return value - Math.floor(value);
}

/** Hue in turns, 0 at red. */
export function hueOf(rgb: Rgb): number {
	const [r, g, b] = rgb;
	const mx = Math.max(r, g, b);
	const mn = Math.min(r, g, b);
	const d = mx - mn;
	if (d <= 1e-5) return 0;
	let h: number;
	if (mx === r) h = (g - b) / d;
	else if (mx === g) h = 2 + (b - r) / d;
	else h = 4 + (r - g) / d;
	return fract(h / 6);
}

/** How much a pixel reads as skin, 0 to 1. Mirrors the shader exactly. */
export function skinWeight(rgb: Rgb): number {
	const mx = Math.max(rgb[0], rgb[1], rgb[2]);
	const mn = Math.min(rgb[0], rgb[1], rgb[2]);
	const saturation = (mx - mn) / Math.max(mx, 1e-4);
	// The short way round the circle, so hues just below red count as much as those above.
	const hueDistance = Math.abs(fract(hueOf(rgb) - SKIN_HUE_CENTRE + 0.5) - 0.5);
	return (
		(1 - smoothstep(SKIN_HUE_RAMP[0], SKIN_HUE_RAMP[1], hueDistance)) *
		smoothstep(SKIN_SATURATION_RAMP[0], SKIN_SATURATION_RAMP[1], saturation) *
		smoothstep(SKIN_VALUE_RAMP[0], SKIN_VALUE_RAMP[1], mx)
	);
}

/** The palette stage on one pixel, mirroring the shader. */
export function applyPalette(rgb: Rgb, amount: number): [number, number, number] {
	const weight = skinWeight(rgb) * clamp(finite(amount, 0), 0, 1);
	const tint = paletteTint();
	const level = Math.min(luma(rgb), paletteLumaCap());
	const tinted = tint.map((channel) => {
		const full = channel * level;
		// Back toward the tinted pixel's own grey, not the original's, so a bright
		// face flattens into yellow rather than drifting back to white.
		return full + (level - full) * PALETTE_DESATURATION;
	});
	return [
		rgb[0] + (tinted[0] - rgb[0]) * weight,
		rgb[1] + (tinted[1] - rgb[1]) * weight,
		rgb[2] + (tinted[2] - rgb[2]) * weight,
	];
}

export function resolveToonPlan(settings: ToonSettings = {}): ToonPlan {
	const size = clamped(settings.size, 32, 4096, REFERENCE_WEBCAM_SIZE);
	// Texel counts follow the picture's size so the look holds on any webcam.
	const scale = size / REFERENCE_WEBCAM_SIZE;

	const flatten = clamped(settings.flatten, 0, 1, 0);
	const radius = flatten * MAX_FLATTEN_RADIUS * scale;
	// Taps stay inside the unrolled loop; a wide radius spreads them instead of adding more.
	const flattenTaps = radius > 0 ? clamp(Math.round(radius), 1, MAX_KUWAHARA_TAPS) : 0;
	const flattenStep = flattenTaps > 0 ? radius / flattenTaps : 0;

	const requestedLevels = Math.round(finite(settings.levels, 0));
	const levels =
		requestedLevels < MIN_POSTERISE_LEVELS
			? 0
			: Math.min(requestedLevels, MAX_POSTERISE_LEVELS);

	const outlineStrength = clamped(settings.outline, 0, 1, 0);
	const outlineWidth =
		(MIN_OUTLINE_WIDTH +
			clamped(settings.outlineWidth, 0, 1, 0.5) * (MAX_OUTLINE_WIDTH - MIN_OUTLINE_WIDTH)) *
		scale;
	const outlineThreshold =
		MIN_OUTLINE_THRESHOLD +
		clamped(settings.outlineThreshold, 0, 1, DEFAULT_OUTLINE_THRESHOLD) **
			OUTLINE_THRESHOLD_CURVE *
			(MAX_OUTLINE_THRESHOLD - MIN_OUTLINE_THRESHOLD);
	const outlineSoftness = Math.max(
		MIN_OUTLINE_SOFTNESS,
		outlineThreshold * OUTLINE_SOFTNESS_RATIO,
	);

	// The same ranges the CSS path clamps to, so neither path can be fed what the
	// other would refuse.
	const grade: ToonGrade = {
		brightness: inRange(settings.brightness, "brightness"),
		contrast: inRange(settings.contrast, "contrast"),
		saturation: inRange(settings.saturation, "saturation"),
		temperature: inRange(settings.temperature, "temperature"),
	};
	const palette = clamped(settings.palette, 0, 1, 0);

	const gradeNeutral = (Object.keys(grade) as (keyof ToonGrade)[]).every(
		(channel) => grade[channel] === NEUTRAL_WEBCAM_COLOR_GRADE[channel],
	);

	return {
		grade,
		flattenTaps,
		flattenStep,
		levels,
		outlineWidth,
		outlineStrength,
		outlineThreshold,
		outlineSoftness,
		palette,
		neutral:
			gradeNeutral &&
			flattenTaps === 0 &&
			levels === 0 &&
			outlineStrength === 0 &&
			palette === 0,
	};
}

/** The shader's line strength for a Sobel magnitude, so the tuning can be checked. */
export function outlineEdge(gradient: number, plan: ToonPlan): number {
	return smoothstep(
		plan.outlineThreshold - plan.outlineSoftness,
		plan.outlineThreshold + plan.outlineSoftness,
		finite(gradient, 0),
	);
}

export function toonUniformValues(plan: ToonPlan): ToonUniformValues {
	return {
		// The shader takes the tint, not the slider: the sepia amount is CPU work.
		grade: [
			plan.grade.brightness,
			plan.grade.contrast,
			plan.grade.saturation,
			temperatureTint(plan.grade.temperature),
		],
		outline: [
			plan.outlineWidth,
			plan.outlineStrength,
			plan.outlineThreshold,
			plan.outlineSoftness,
		],
		flatten: [plan.flattenTaps, plan.flattenStep],
		posterise: plan.levels,
		palette: plan.palette,
	};
}
