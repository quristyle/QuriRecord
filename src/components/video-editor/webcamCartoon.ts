import {
	DEFAULT_OUTLINE_THRESHOLD,
	MAX_POSTERISE_LEVELS,
	MIN_POSTERISE_LEVELS,
	type ToonSettings,
} from "@/lib/exporter/toonShading";
import type { WebcamOverlaySettings } from "./types";
import {
	getWebcamColorGradeFilter,
	resolveWebcamColorGrade,
	type WebcamColorGradeSettings,
} from "./webcamColorGrade";

export interface WebcamCartoon {
	/** Flattening, banding and line darkness at once; zero turns the filter off. */
	cartoonAmount: number;
	cartoonOutlineWidth: number;
	/** Gradient a line starts at: zero draws every edge, one only the strongest. */
	cartoonOutlineThreshold: number;
	/** Skin toward flat yellow. Apart from the amount because it suits few cameras. */
	cartoonPalette: number;
}

export const NEUTRAL_WEBCAM_CARTOON: WebcamCartoon = {
	cartoonAmount: 0,
	cartoonOutlineWidth: 0.5,
	cartoonOutlineThreshold: DEFAULT_OUTLINE_THRESHOLD,
	cartoonPalette: 0,
};

export const WEBCAM_CARTOON_RANGE: Record<keyof WebcamCartoon, { min: number; max: number }> = {
	cartoonAmount: { min: 0, max: 1 },
	cartoonOutlineWidth: { min: 0, max: 1 },
	cartoonOutlineThreshold: { min: 0, max: 1 },
	cartoonPalette: { min: 0, max: 1 },
};

/** Which cartoon draws the camera. The model takes no style parameters of its own. */
export type WebcamCartoonMode = NonNullable<WebcamOverlaySettings["cartoonMode"]>;
export const DEFAULT_WEBCAM_CARTOON_MODE: WebcamCartoonMode = "shader";
/** Fully the model's frame, so the mode means what it says until it is dialled back. */
export const DEFAULT_WEBCAM_CARTOON_ML_BLEND = 1;
export const WEBCAM_CARTOON_ML_BLEND_RANGE = { min: 0, max: 1 };

export interface WebcamMlCartoon {
	/** How much of the model's frame replaces the camera, one being all of it. */
	blend: number;
}

export type WebcamCartoonSettings = Partial<
	Pick<WebcamOverlaySettings, keyof WebcamCartoon | "cartoonMode" | "cartoonMlBlend">
>;

/** Both halves of the camera's look; one call decides which one grades it. */
export type WebcamImageSettings = WebcamColorGradeSettings & WebcamCartoonSettings;

function resolveChannel(value: number | undefined, channel: keyof WebcamCartoon): number {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return NEUTRAL_WEBCAM_CARTOON[channel];
	}
	const { min, max } = WEBCAM_CARTOON_RANGE[channel];
	return Math.min(max, Math.max(min, value));
}

export function resolveWebcamCartoon(webcam?: WebcamCartoonSettings | null): WebcamCartoon {
	return {
		cartoonAmount: resolveChannel(webcam?.cartoonAmount, "cartoonAmount"),
		cartoonOutlineWidth: resolveChannel(webcam?.cartoonOutlineWidth, "cartoonOutlineWidth"),
		cartoonOutlineThreshold: resolveChannel(
			webcam?.cartoonOutlineThreshold,
			"cartoonOutlineThreshold",
		),
		cartoonPalette: resolveChannel(webcam?.cartoonPalette, "cartoonPalette"),
	};
}

export function resolveWebcamCartoonMode(webcam?: WebcamCartoonSettings | null): WebcamCartoonMode {
	return webcam?.cartoonMode === "ml" ? "ml" : DEFAULT_WEBCAM_CARTOON_MODE;
}

export function resolveWebcamMlCartoon(webcam?: WebcamCartoonSettings | null): WebcamMlCartoon {
	const blend = webcam?.cartoonMlBlend;
	if (typeof blend !== "number" || !Number.isFinite(blend)) {
		return { blend: DEFAULT_WEBCAM_CARTOON_ML_BLEND };
	}
	const { min, max } = WEBCAM_CARTOON_ML_BLEND_RANGE;
	return { blend: Math.min(max, Math.max(min, blend)) };
}

/** Whether the shader's own controls ask for anything, whichever mode is chosen. */
function hasShaderCartoon(webcam?: WebcamCartoonSettings | null): boolean {
	const cartoon = resolveWebcamCartoon(webcam);
	return cartoon.cartoonAmount > 0 || cartoon.cartoonPalette > 0;
}

/** Whether the shader is drawing. Line width and threshold alone change nothing. */
export function isWebcamCartoonActive(webcam?: WebcamCartoonSettings | null): boolean {
	return resolveWebcamCartoonMode(webcam) !== "ml" && hasShaderCartoon(webcam);
}

/** Whether the model is drawing. A blend of zero leaves the camera untouched. */
export function isWebcamMlCartoonActive(webcam?: WebcamCartoonSettings | null): boolean {
	return resolveWebcamCartoonMode(webcam) === "ml" && resolveWebcamMlCartoon(webcam).blend > 0;
}

/** Whether every control still sits where it started, so Reset has nothing to do. */
export function isNeutralWebcamCartoon(webcam?: WebcamCartoonSettings | null): boolean {
	if (resolveWebcamCartoonMode(webcam) !== DEFAULT_WEBCAM_CARTOON_MODE) return false;
	if (resolveWebcamMlCartoon(webcam).blend !== DEFAULT_WEBCAM_CARTOON_ML_BLEND) return false;
	const cartoon = resolveWebcamCartoon(webcam);
	return (Object.keys(NEUTRAL_WEBCAM_CARTOON) as (keyof WebcamCartoon)[]).every(
		(channel) => cartoon[channel] === NEUTRAL_WEBCAM_CARTOON[channel],
	);
}

/** Bands the amount asks for: the stronger the look, the fewer and flatter the tones. */
export function getCartoonPosteriseLevels(amount: number): number {
	if (!(amount > 0)) return 0;
	const span = MAX_POSTERISE_LEVELS - MIN_POSTERISE_LEVELS - 1;
	return Math.round(MAX_POSTERISE_LEVELS - Math.min(amount, 1) * span);
}

/**
 * How one camera frame is graded. No member of this union both names a CSS filter
 * and asks for the shader, so the grade cannot reach the same pixel twice: the
 * shader repeats it internally, on its own samples, where CSS cannot follow.
 * The model has no grade of its own, so its member keeps the CSS filter and wears
 * it once, on the stylised frame — and can never also carry shader settings.
 */
export type WebcamImagePlan =
	| { mode: "plain"; toon: null; ml: null; colorFilter: string }
	| { mode: "shader"; toon: ToonSettings; ml: null; colorFilter: "none" }
	| { mode: "ml"; toon: null; ml: WebcamMlCartoon; colorFilter: string };

/**
 * Pass `shader: false` where no toon pass is drawing this frame — an unavailable
 * renderer, or a path that has no shader at all — to fall back to the CSS grade.
 * Pass `ml: false` where no model is loaded, which drops back to the shader the
 * project still carries, or to no cartoon at all.
 */
export function planWebcamImage(
	webcam?: WebcamImageSettings | null,
	options?: { shader?: boolean; ml?: boolean },
): WebcamImagePlan {
	if (isWebcamMlCartoonActive(webcam) && options?.ml !== false) {
		return {
			mode: "ml",
			toon: null,
			ml: resolveWebcamMlCartoon(webcam),
			colorFilter: getWebcamColorGradeFilter(webcam),
		};
	}
	// The shader's own controls, not the mode: a model that cannot draw leaves the
	// shader the project still carries, and nothing at all when it carries none.
	if (options?.shader === false || !hasShaderCartoon(webcam)) {
		return {
			mode: "plain",
			toon: null,
			ml: null,
			colorFilter: getWebcamColorGradeFilter(webcam),
		};
	}
	const cartoon = resolveWebcamCartoon(webcam);
	return {
		mode: "shader",
		ml: null,
		colorFilter: "none",
		toon: {
			...resolveWebcamColorGrade(webcam),
			flatten: cartoon.cartoonAmount,
			levels: getCartoonPosteriseLevels(cartoon.cartoonAmount),
			outline: cartoon.cartoonAmount,
			outlineWidth: cartoon.cartoonOutlineWidth,
			outlineThreshold: cartoon.cartoonOutlineThreshold,
			palette: cartoon.cartoonPalette,
		},
	};
}
