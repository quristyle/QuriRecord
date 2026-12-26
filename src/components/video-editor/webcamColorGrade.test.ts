import { describe, expect, it } from "vitest";
import {
	getWebcamColorGradeFilter,
	isNeutralWebcamColorGrade,
	NEUTRAL_WEBCAM_COLOR_GRADE,
	resolveWebcamColorGrade,
	WEBCAM_COLOR_GRADE_RANGE,
} from "./webcamColorGrade";

describe("resolveWebcamColorGrade", () => {
	it("reads a project saved before colour grading as neutral", () => {
		expect(resolveWebcamColorGrade(undefined)).toEqual(NEUTRAL_WEBCAM_COLOR_GRADE);
		expect(resolveWebcamColorGrade({})).toEqual(NEUTRAL_WEBCAM_COLOR_GRADE);
		expect(isNeutralWebcamColorGrade({})).toBe(true);
	});

	it("clamps each channel to its slider range and ignores broken numbers", () => {
		expect(
			resolveWebcamColorGrade({
				brightness: 9,
				contrast: -4,
				saturation: Number.NaN,
				temperature: 480,
			}),
		).toEqual({
			brightness: WEBCAM_COLOR_GRADE_RANGE.brightness.max,
			contrast: WEBCAM_COLOR_GRADE_RANGE.contrast.min,
			saturation: NEUTRAL_WEBCAM_COLOR_GRADE.saturation,
			temperature: WEBCAM_COLOR_GRADE_RANGE.temperature.max,
		});
	});

	it("treats a graded camera as non-neutral", () => {
		expect(isNeutralWebcamColorGrade({ brightness: 1.1 })).toBe(false);
		expect(isNeutralWebcamColorGrade({ contrast: 0.9 })).toBe(false);
		expect(isNeutralWebcamColorGrade({ saturation: 0 })).toBe(false);
		expect(isNeutralWebcamColorGrade({ temperature: -5 })).toBe(false);
		expect(isNeutralWebcamColorGrade({ saturation: -3 })).toBe(false);
		// A value that is not a number is not a grade.
		expect(isNeutralWebcamColorGrade({ brightness: Number.POSITIVE_INFINITY })).toBe(true);
	});
});

describe("getWebcamColorGradeFilter", () => {
	it("describes an ungraded camera as the identity both engines accept", () => {
		expect(getWebcamColorGradeFilter(undefined)).toBe("none");
		expect(
			getWebcamColorGradeFilter({
				brightness: 1,
				contrast: 1,
				saturation: 1,
				temperature: 0,
			}),
		).toBe("none");
	});

	it("emits only the channels that move, in a stable order", () => {
		expect(getWebcamColorGradeFilter({ brightness: 1.2 })).toBe("brightness(1.2)");
		expect(getWebcamColorGradeFilter({ contrast: 0.8 })).toBe("contrast(0.8)");
		expect(getWebcamColorGradeFilter({ saturation: 1.5 })).toBe("saturate(1.5)");
		expect(getWebcamColorGradeFilter({ saturation: 0.5, brightness: 1.1, contrast: 1.2 })).toBe(
			"brightness(1.1) contrast(1.2) saturate(0.5)",
		);
	});

	it("tints warm with sepia and cool with its inverted complement", () => {
		expect(getWebcamColorGradeFilter({ temperature: 100 })).toBe("sepia(0.3) saturate(1.3)");
		expect(getWebcamColorGradeFilter({ temperature: -100 })).toBe(
			"invert(1) sepia(0.3) invert(1) saturate(1.3)",
		);
		expect(getWebcamColorGradeFilter({ temperature: 50 })).toBe("sepia(0.15) saturate(1.15)");
	});

	it("rounds long fractions so the string stays comparable", () => {
		expect(getWebcamColorGradeFilter({ brightness: 1.0000004, temperature: 7 })).toBe(
			"brightness(1) sepia(0.021) saturate(1.021)",
		);
	});

	it("keeps every graded channel in one chain", () => {
		expect(
			getWebcamColorGradeFilter({
				brightness: 1.1,
				contrast: 0.95,
				saturation: 1.2,
				temperature: -40,
			}),
		).toBe(
			"brightness(1.1) contrast(0.95) saturate(1.2) invert(1) sepia(0.12) invert(1) saturate(1.12)",
		);
	});
});
