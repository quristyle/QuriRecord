import type { ProjectEditorState } from "./projectPersistenceTypes";
import { clamp, isFiniteNumber } from "./projectPersistenceUtils";
import {
	DEFAULT_WEBCAM_MARGIN,
	DEFAULT_WEBCAM_OVERLAY,
	DEFAULT_WEBCAM_POSITION_PRESET,
	DEFAULT_WEBCAM_POSITION_X,
	DEFAULT_WEBCAM_POSITION_Y,
	DEFAULT_WEBCAM_REACT_TO_ZOOM,
	DEFAULT_WEBCAM_ROUNDNESS,
	DEFAULT_WEBCAM_SHADOW,
	DEFAULT_WEBCAM_SIZE,
	DEFAULT_WEBCAM_TIME_OFFSET_MS,
	WEBCAM_ROUNDNESS_VERSION,
	type WebcamOverlaySettings,
} from "./types";
import {
	DEFAULT_WEBCAM_CARTOON_ML_BLEND,
	NEUTRAL_WEBCAM_CARTOON,
	type WebcamCartoon,
	WEBCAM_CARTOON_ML_BLEND_RANGE,
	WEBCAM_CARTOON_RANGE,
} from "./webcamCartoon";
import {
	NEUTRAL_WEBCAM_COLOR_GRADE,
	type WebcamColorGrade,
	WEBCAM_COLOR_GRADE_RANGE,
} from "./webcamColorGrade";
import { normalizeWebcamHiddenRanges } from "./webcamHiddenRanges";
import { normalizeWebcamCropRegion } from "./webcamOverlay";

// Absent stays absent: a project saved before colour grading keeps its shape on disk.
function normalizeColorGradeChannel(
	value: number | undefined,
	channel: keyof WebcamColorGrade,
): number | undefined {
	if (!isFiniteNumber(value)) return undefined;
	const { min, max } = WEBCAM_COLOR_GRADE_RANGE[channel];
	const clamped = clamp(value, min, max);
	return clamped === NEUTRAL_WEBCAM_COLOR_GRADE[channel] ? undefined : clamped;
}

// Absent stays absent here too: a project saved before the cartoon keeps its shape.
function normalizeCartoonChannel(
	value: number | undefined,
	channel: keyof WebcamCartoon,
): number | undefined {
	if (!isFiniteNumber(value)) return undefined;
	const { min, max } = WEBCAM_CARTOON_RANGE[channel];
	const clamped = clamp(value, min, max);
	return clamped === NEUTRAL_WEBCAM_CARTOON[channel] ? undefined : clamped;
}

// Absent stays absent again: a fully blended model frame is what the mode means.
function normalizeCartoonMlBlend(value: number | undefined): number | undefined {
	if (!isFiniteNumber(value)) return undefined;
	const { min, max } = WEBCAM_CARTOON_ML_BLEND_RANGE;
	const clamped = clamp(value, min, max);
	return clamped === DEFAULT_WEBCAM_CARTOON_ML_BLEND ? undefined : clamped;
}

export function normalizeProjectWebcam(editor: Partial<ProjectEditorState>): WebcamOverlaySettings {
	const webcam: Partial<WebcamOverlaySettings> =
		editor.webcam && typeof editor.webcam === "object" ? editor.webcam : {};

	const webcamSourcePath = typeof webcam.sourcePath === "string" ? webcam.sourcePath : null;
	const shape =
		webcam.shape === "circle" || webcam.shape === "squircle" || webcam.shape === "rectangle"
			? webcam.shape
			: undefined;

	const legacyZoomScaleEffect = isFiniteNumber(
		(webcam as Partial<{ zoomScaleEffect: number }>).zoomScaleEffect,
	)
		? (webcam as Partial<{ zoomScaleEffect: number }>).zoomScaleEffect
		: null;
	return {
		previewFrame: webcam.previewFrame === "standard" ? "standard" : "soft-blur",
		shape: shape ?? (editor.webcam ? "squircle" : DEFAULT_WEBCAM_OVERLAY.shape),
		visibleRanges: Array.isArray(webcam.visibleRanges)
			? webcam.visibleRanges
					.filter(
						(range) =>
							isFiniteNumber(range?.startMs) &&
							isFiniteNumber(range?.endMs) &&
							range.startMs >= 0 &&
							range.endMs > range.startMs,
					)
					.map(({ startMs, endMs }) => ({ startMs, endMs }))
			: undefined,
		hiddenRanges: normalizeWebcamHiddenRanges(webcam.hiddenRanges),
		enabled:
			typeof webcam.enabled === "boolean" ? webcam.enabled : DEFAULT_WEBCAM_OVERLAY.enabled,
		sourcePath: webcamSourcePath,
		loop: typeof webcam.loop === "boolean" ? webcam.loop : undefined,
		mirror: typeof webcam.mirror === "boolean" ? webcam.mirror : DEFAULT_WEBCAM_OVERLAY.mirror,
		cropRegion: normalizeWebcamCropRegion(webcam.cropRegion),
		positionPreset:
			webcam.positionPreset === "top-left" ||
			webcam.positionPreset === "top-center" ||
			webcam.positionPreset === "top-right" ||
			webcam.positionPreset === "center-left" ||
			webcam.positionPreset === "center" ||
			webcam.positionPreset === "center-right" ||
			webcam.positionPreset === "bottom-left" ||
			webcam.positionPreset === "bottom-center" ||
			webcam.positionPreset === "bottom-right" ||
			webcam.positionPreset === "custom"
				? webcam.positionPreset
				: webcam.corner === "top-left" ||
						webcam.corner === "top-right" ||
						webcam.corner === "bottom-left" ||
						webcam.corner === "bottom-right"
					? webcam.corner
					: DEFAULT_WEBCAM_POSITION_PRESET,
		positionX: isFiniteNumber(webcam.positionX)
			? clamp(webcam.positionX, 0, 1)
			: DEFAULT_WEBCAM_POSITION_X,
		positionY: isFiniteNumber(webcam.positionY)
			? clamp(webcam.positionY, 0, 1)
			: DEFAULT_WEBCAM_POSITION_Y,
		corner:
			webcam.corner === "top-left" ||
			webcam.corner === "top-right" ||
			webcam.corner === "bottom-left" ||
			webcam.corner === "bottom-right"
				? webcam.corner
				: DEFAULT_WEBCAM_OVERLAY.corner,
		size: isFiniteNumber(webcam.size) ? clamp(webcam.size, 10, 100) : DEFAULT_WEBCAM_SIZE,
		width: isFiniteNumber(webcam.width)
			? clamp(webcam.width, 10, 100)
			: isFiniteNumber(webcam.size)
				? clamp(webcam.size, 10, 100)
				: DEFAULT_WEBCAM_SIZE,
		height: isFiniteNumber(webcam.height)
			? clamp(webcam.height, 10, 100)
			: isFiniteNumber(webcam.size)
				? clamp(webcam.size, 10, 100)
				: DEFAULT_WEBCAM_SIZE,
		reactToZoom:
			typeof webcam.reactToZoom === "boolean"
				? webcam.reactToZoom
				: legacyZoomScaleEffect != null
					? legacyZoomScaleEffect > 0
					: DEFAULT_WEBCAM_REACT_TO_ZOOM,
		roundness:
			webcam.roundnessVersion === WEBCAM_ROUNDNESS_VERSION && isFiniteNumber(webcam.roundness)
				? clamp(webcam.roundness, 0, 100)
				: DEFAULT_WEBCAM_ROUNDNESS,
		roundnessVersion: WEBCAM_ROUNDNESS_VERSION,
		shadow: isFiniteNumber(webcam.shadow) ? clamp(webcam.shadow, 0, 1) : DEFAULT_WEBCAM_SHADOW,
		timeOffsetMs: isFiniteNumber(webcam.timeOffsetMs)
			? Math.round(webcam.timeOffsetMs)
			: DEFAULT_WEBCAM_TIME_OFFSET_MS,
		margin: isFiniteNumber(webcam.margin) ? clamp(webcam.margin, 0, 96) : DEFAULT_WEBCAM_MARGIN,
		brightness: normalizeColorGradeChannel(webcam.brightness, "brightness"),
		contrast: normalizeColorGradeChannel(webcam.contrast, "contrast"),
		saturation: normalizeColorGradeChannel(webcam.saturation, "saturation"),
		temperature: normalizeColorGradeChannel(webcam.temperature, "temperature"),
		cartoonAmount: normalizeCartoonChannel(webcam.cartoonAmount, "cartoonAmount"),
		cartoonOutlineWidth: normalizeCartoonChannel(
			webcam.cartoonOutlineWidth,
			"cartoonOutlineWidth",
		),
		cartoonOutlineThreshold: normalizeCartoonChannel(
			webcam.cartoonOutlineThreshold,
			"cartoonOutlineThreshold",
		),
		cartoonPalette: normalizeCartoonChannel(webcam.cartoonPalette, "cartoonPalette"),
		cartoonMode: webcam.cartoonMode === "ml" ? "ml" : undefined,
		cartoonMlBlend: normalizeCartoonMlBlend(webcam.cartoonMlBlend),
	};
}
