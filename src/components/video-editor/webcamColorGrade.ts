import type { WebcamOverlaySettings } from "./types";

export interface WebcamColorGrade {
	brightness: number;
	contrast: number;
	saturation: number;
	/** Negative is cool, positive is warm. */
	temperature: number;
}

export const NEUTRAL_WEBCAM_COLOR_GRADE: WebcamColorGrade = {
	brightness: 1,
	contrast: 1,
	saturation: 1,
	temperature: 0,
};

export const WEBCAM_COLOR_GRADE_RANGE: Record<
	keyof WebcamColorGrade,
	{ min: number; max: number }
> = {
	brightness: { min: 0.5, max: 1.5 },
	contrast: { min: 0.5, max: 1.5 },
	saturation: { min: 0, max: 2 },
	temperature: { min: -100, max: 100 },
};

/** Strongest sepia blend a full warm or cool tint mixes in. */
const MAX_TINT = 0.3;

export type WebcamColorGradeSettings = Partial<
	Pick<WebcamOverlaySettings, "brightness" | "contrast" | "saturation" | "temperature">
>;

function resolveChannel(value: number | undefined, channel: keyof WebcamColorGrade): number {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return NEUTRAL_WEBCAM_COLOR_GRADE[channel];
	}
	const { min, max } = WEBCAM_COLOR_GRADE_RANGE[channel];
	return Math.min(max, Math.max(min, value));
}

export function resolveWebcamColorGrade(
	webcam?: WebcamColorGradeSettings | null,
): WebcamColorGrade {
	return {
		brightness: resolveChannel(webcam?.brightness, "brightness"),
		contrast: resolveChannel(webcam?.contrast, "contrast"),
		saturation: resolveChannel(webcam?.saturation, "saturation"),
		temperature: resolveChannel(webcam?.temperature, "temperature"),
	};
}

export function isNeutralWebcamColorGrade(webcam?: WebcamColorGradeSettings | null): boolean {
	const grade = resolveWebcamColorGrade(webcam);
	return (
		grade.brightness === NEUTRAL_WEBCAM_COLOR_GRADE.brightness &&
		grade.contrast === NEUTRAL_WEBCAM_COLOR_GRADE.contrast &&
		grade.saturation === NEUTRAL_WEBCAM_COLOR_GRADE.saturation &&
		grade.temperature === NEUTRAL_WEBCAM_COLOR_GRADE.temperature
	);
}

function format(value: number): string {
	return String(Math.round(value * 1000) / 1000);
}

/**
 * The one description of the grade, written in the filter syntax CSS and
 * `CanvasRenderingContext2D.filter` both read, so the preview and the export
 * cannot drift. Returns `"none"`, valid in both, when nothing is graded.
 */
export function getWebcamColorGradeFilter(webcam?: WebcamColorGradeSettings | null): string {
	const grade = resolveWebcamColorGrade(webcam);
	const parts: string[] = [];
	if (grade.brightness !== NEUTRAL_WEBCAM_COLOR_GRADE.brightness) {
		parts.push(`brightness(${format(grade.brightness)})`);
	}
	if (grade.contrast !== NEUTRAL_WEBCAM_COLOR_GRADE.contrast) {
		parts.push(`contrast(${format(grade.contrast)})`);
	}
	if (grade.saturation !== NEUTRAL_WEBCAM_COLOR_GRADE.saturation) {
		parts.push(`saturate(${format(grade.saturation)})`);
	}
	const tint = (Math.abs(grade.temperature) / 100) * MAX_TINT;
	if (tint > 0) {
		// Sepia is the only channel-weighted blend both filter engines offer.
		// Inverting around it turns that warm blend into its cool complement, and
		// the saturate pass gives back the chroma the blend takes away.
		parts.push(
			grade.temperature > 0
				? `sepia(${format(tint)})`
				: `invert(1) sepia(${format(tint)}) invert(1)`,
			`saturate(${format(1 + tint)})`,
		);
	}
	return parts.length > 0 ? parts.join(" ") : "none";
}
