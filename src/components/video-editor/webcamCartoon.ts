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

export type WebcamCartoonSettings = Partial<Pick<WebcamOverlaySettings, keyof WebcamCartoon>>;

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

/** Whether anything is drawn differently. Line width and threshold alone change nothing. */
export function isWebcamCartoonActive(webcam?: WebcamCartoonSettings | null): boolean {
	const cartoon = resolveWebcamCartoon(webcam);
	return cartoon.cartoonAmount > 0 || cartoon.cartoonPalette > 0;
}

/** Whether every control still sits where it started, so Reset has nothing to do. */
export function isNeutralWebcamCartoon(webcam?: WebcamCartoonSettings | null): boolean {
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
 */
export type WebcamImagePlan =
	| { toon: null; colorFilter: string }
	| { toon: ToonSettings; colorFilter: "none" };

/**
 * Pass `shader: false` where no toon pass is drawing this frame — an unavailable
 * renderer, or a path that has no shader at all — to fall back to the CSS grade.
 */
export function planWebcamImage(
	webcam?: WebcamImageSettings | null,
	options?: { shader?: boolean },
): WebcamImagePlan {
	if (options?.shader === false || !isWebcamCartoonActive(webcam)) {
		return { toon: null, colorFilter: getWebcamColorGradeFilter(webcam) };
	}
	const cartoon = resolveWebcamCartoon(webcam);
	return {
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
