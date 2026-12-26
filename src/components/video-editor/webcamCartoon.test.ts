import { describe, expect, it } from "vitest";
import { getWebcamMlTextureSize } from "@/lib/exporter/webcamMlToonPass";
import { getWebcamToonTextureSize } from "@/lib/exporter/webcamToonPass";
import {
	MAX_POSTERISE_LEVELS,
	MIN_POSTERISE_LEVELS,
	resolveToonPlan,
} from "@/lib/exporter/toonShading";
import { normalizeProjectWebcam } from "./projectWebcamNormalization";
import type { WebcamOverlaySettings } from "./types";
import {
	getCartoonPosteriseLevels,
	isNeutralWebcamCartoon,
	isWebcamCartoonActive,
	isWebcamMlCartoonActive,
	NEUTRAL_WEBCAM_CARTOON,
	planWebcamImage,
	resolveWebcamCartoon,
	resolveWebcamCartoonMode,
	type WebcamImageSettings,
} from "./webcamCartoon";
import { getWebcamColorGradeFilter, resolveWebcamColorGrade } from "./webcamColorGrade";

const GRADES: WebcamImageSettings[] = [
	{},
	{ brightness: 1.3 },
	{ contrast: 0.7 },
	{ saturation: 1.8 },
	{ temperature: 60 },
	{ temperature: -45 },
	{ brightness: 0.8, contrast: 1.4, saturation: 0.2, temperature: 100 },
];

const CARTOONS: WebcamImageSettings[] = [
	{},
	{ cartoonAmount: 0.4 },
	{ cartoonAmount: 1 },
	{ cartoonPalette: 0.6 },
	{ cartoonAmount: 0.2, cartoonPalette: 1, cartoonOutlineWidth: 0.9 },
	{ cartoonOutlineWidth: 0.9, cartoonOutlineThreshold: 0.1 },
];

describe("resolveWebcamCartoon", () => {
	it("falls back to the neutral settings", () => {
		expect(resolveWebcamCartoon(undefined)).toEqual(NEUTRAL_WEBCAM_CARTOON);
		expect(resolveWebcamCartoon({})).toEqual(NEUTRAL_WEBCAM_CARTOON);
		expect(resolveWebcamCartoon({ cartoonAmount: Number.NaN })).toEqual(NEUTRAL_WEBCAM_CARTOON);
	});

	it("clamps every channel into its range", () => {
		expect(resolveWebcamCartoon({ cartoonAmount: 4, cartoonPalette: -2 })).toMatchObject({
			cartoonAmount: 1,
			cartoonPalette: 0,
		});
	});

	it("counts only the stages that change a pixel as active", () => {
		expect(isWebcamCartoonActive({})).toBe(false);
		expect(isWebcamCartoonActive({ cartoonOutlineWidth: 1 })).toBe(false);
		expect(isWebcamCartoonActive({ cartoonOutlineThreshold: 0 })).toBe(false);
		expect(isWebcamCartoonActive({ cartoonAmount: 0.01 })).toBe(true);
		expect(isWebcamCartoonActive({ cartoonPalette: 0.01 })).toBe(true);
	});

	it("reports a moved control even when it draws nothing yet", () => {
		expect(isNeutralWebcamCartoon({})).toBe(true);
		expect(isNeutralWebcamCartoon({ cartoonOutlineWidth: 1 })).toBe(false);
		expect(isNeutralWebcamCartoon({ cartoonAmount: 0.5 })).toBe(false);
	});

	it("takes bands away as the amount rises", () => {
		expect(getCartoonPosteriseLevels(0)).toBe(0);
		expect(getCartoonPosteriseLevels(1)).toBeGreaterThanOrEqual(MIN_POSTERISE_LEVELS);
		expect(getCartoonPosteriseLevels(0.0001)).toBe(MAX_POSTERISE_LEVELS);
		expect(getCartoonPosteriseLevels(1)).toBeLessThan(getCartoonPosteriseLevels(0.5));
	});
});

describe("planWebcamImage", () => {
	it("keeps the CSS grade while nothing is cartooned", () => {
		for (const grade of GRADES) {
			const plan = planWebcamImage(grade);
			expect(plan.toon).toBeNull();
			expect(plan.colorFilter).toBe(getWebcamColorGradeFilter(grade));
		}
	});

	it("never grades the same pixel twice", () => {
		for (const grade of GRADES) {
			for (const cartoon of CARTOONS) {
				const webcam = { ...grade, ...cartoon };
				const plan = planWebcamImage(webcam);
				if (plan.toon === null) {
					// Only one of the two can carry the grade, and here it is CSS.
					expect(isWebcamCartoonActive(webcam)).toBe(false);
					expect(plan.colorFilter).toBe(getWebcamColorGradeFilter(webcam));
					continue;
				}
				expect(plan.colorFilter).toBe("none");
				const resolved = resolveToonPlan(plan.toon);
				// The shader repeats the same grade the CSS filter would have applied.
				expect(resolved.grade).toEqual(resolveWebcamColorGrade(webcam));
				// A filter that switches itself off would drop that grade entirely.
				expect(resolved.neutral).toBe(false);
			}
		}
	});

	it("falls back to the CSS grade where no shader is drawing", () => {
		for (const grade of GRADES) {
			const webcam = { ...grade, cartoonAmount: 0.8, cartoonPalette: 0.5 };
			const plan = planWebcamImage(webcam, { shader: false });
			expect(plan.toon).toBeNull();
			expect(plan.colorFilter).toBe(getWebcamColorGradeFilter(webcam));
		}
	});
});

describe("normalizeProjectWebcam", () => {
	const settings = (webcam: Partial<WebcamOverlaySettings>) =>
		normalizeProjectWebcam({ webcam: webcam as WebcamOverlaySettings });

	it("leaves a project saved before the cartoon unchanged", () => {
		const normalized = settings({ enabled: true });
		expect(normalized.cartoonAmount).toBeUndefined();
		expect(normalized.cartoonOutlineWidth).toBeUndefined();
		expect(normalized.cartoonOutlineThreshold).toBeUndefined();
		expect(normalized.cartoonPalette).toBeUndefined();
	});

	it("drops a control that was put back where it started", () => {
		expect(settings({ cartoonAmount: 0 }).cartoonAmount).toBeUndefined();
		expect(
			settings({ cartoonOutlineWidth: NEUTRAL_WEBCAM_CARTOON.cartoonOutlineWidth })
				.cartoonOutlineWidth,
		).toBeUndefined();
		expect(
			settings({ cartoonOutlineThreshold: NEUTRAL_WEBCAM_CARTOON.cartoonOutlineThreshold })
				.cartoonOutlineThreshold,
		).toBeUndefined();
	});

	it("clamps and keeps the values that do something", () => {
		const normalized = settings({
			cartoonAmount: 9,
			cartoonOutlineWidth: -1,
			cartoonOutlineThreshold: 0.8,
			cartoonPalette: 0.25,
		});
		expect(normalized.cartoonAmount).toBe(1);
		expect(normalized.cartoonOutlineWidth).toBe(0);
		expect(normalized.cartoonOutlineThreshold).toBe(0.8);
		expect(normalized.cartoonPalette).toBe(0.25);
	});

	it("round-trips the settings it keeps", () => {
		const once = settings({ cartoonAmount: 0.6, cartoonPalette: 0.3 });
		expect(settings(once)).toEqual(once);
	});
});

describe("getWebcamToonTextureSize", () => {
	it("draws the camera near the size the bubble shows it at", () => {
		const texture = getWebcamToonTextureSize({
			sourceWidth: 1280,
			sourceHeight: 720,
			displayShortSide: 300,
		});
		expect(texture).not.toBeNull();
		// The shorter side is what setToon scales its radii by.
		expect(Math.min(texture!.width, texture!.height)).toBe(texture!.size);
		expect(texture!.size).toBeGreaterThanOrEqual(300);
		expect(texture!.width / texture!.height).toBeCloseTo(1280 / 720, 2);
	});

	it("measures the cropped part, not the whole frame", () => {
		const cropped = getWebcamToonTextureSize({
			sourceWidth: 1280,
			sourceHeight: 720,
			cropRegion: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
			displayShortSide: 300,
		});
		const whole = getWebcamToonTextureSize({
			sourceWidth: 1280,
			sourceHeight: 720,
			displayShortSide: 300,
		});
		expect(cropped!.size).toBe(whole!.size);
		expect(cropped!.height).toBeGreaterThan(whole!.height);
	});

	it("quantises the size so a zoom does not resize the texture every frame", () => {
		const sizes = [300, 305, 310, 320].map(
			(displayShortSide) =>
				getWebcamToonTextureSize({
					sourceWidth: 640,
					sourceHeight: 480,
					displayShortSide,
				})!.size,
		);
		expect(new Set(sizes).size).toBe(1);
	});

	it("refuses a source it cannot measure", () => {
		expect(
			getWebcamToonTextureSize({
				sourceWidth: 0,
				sourceHeight: 720,
				displayShortSide: 300,
			}),
		).toBeNull();
	});
});

describe("the model cartoon mode", () => {
	const ML: WebcamImageSettings = { cartoonMode: "ml" };

	it("is off until it is chosen, and off again at a blend of zero", () => {
		expect(isWebcamMlCartoonActive({})).toBe(false);
		expect(isWebcamMlCartoonActive(ML)).toBe(true);
		expect(isWebcamMlCartoonActive({ ...ML, cartoonMlBlend: 0 })).toBe(false);
		expect(resolveWebcamCartoonMode({})).toBe("shader");
		expect(resolveWebcamCartoonMode(ML)).toBe("ml");
	});

	it("takes the shader's place rather than running beside it", () => {
		const webcam = { ...ML, cartoonAmount: 1, cartoonPalette: 1 };
		expect(isWebcamCartoonActive(webcam)).toBe(false);
		const plan = planWebcamImage(webcam);
		expect(plan.mode).toBe("ml");
		expect(plan.toon).toBeNull();
	});

	it("never grades the same pixel twice", () => {
		for (const grade of GRADES) {
			const webcam = { ...grade, ...ML };
			const plan = planWebcamImage(webcam);
			expect(plan.ml).not.toBeNull();
			// The model has no grade of its own, so CSS carries it, exactly once.
			expect(plan.colorFilter).toBe(getWebcamColorGradeFilter(webcam));
			expect(plan.toon).toBeNull();
		}
	});

	it("falls back to the shader the project still carries when no model is loaded", () => {
		const withShader = planWebcamImage({ ...ML, cartoonAmount: 0.8 }, { ml: false });
		expect(withShader.mode).toBe("shader");
		expect(withShader.toon).not.toBeNull();
		expect(withShader.colorFilter).toBe("none");
	});

	it("falls back to no cartoon at all when the project carries no shader either", () => {
		const plain = planWebcamImage({ ...ML, brightness: 1.2 }, { ml: false });
		expect(plain.mode).toBe("plain");
		expect(plain.toon).toBeNull();
		expect(plain.ml).toBeNull();
		expect(plain.colorFilter).toBe(getWebcamColorGradeFilter({ brightness: 1.2 }));
	});

	it("counts as a change the Reset button can undo", () => {
		expect(isNeutralWebcamCartoon({})).toBe(true);
		expect(isNeutralWebcamCartoon(ML)).toBe(false);
		expect(isNeutralWebcamCartoon({ cartoonMlBlend: 0.4 })).toBe(false);
	});
});

describe("normalizeProjectWebcam for the model mode", () => {
	const settings = (webcam: Partial<WebcamOverlaySettings>) =>
		normalizeProjectWebcam({ webcam: webcam as WebcamOverlaySettings });

	it("leaves a project saved before the model unchanged", () => {
		const normalized = settings({ enabled: true });
		expect(normalized.cartoonMode).toBeUndefined();
		expect(normalized.cartoonMlBlend).toBeUndefined();
	});

	it("drops a mode and a blend that are already where they started", () => {
		expect(settings({ cartoonMode: "shader" }).cartoonMode).toBeUndefined();
		expect(settings({ cartoonMlBlend: 1 }).cartoonMlBlend).toBeUndefined();
		expect(
			settings({ cartoonMode: "nonsense" as unknown as "ml" }).cartoonMode,
		).toBeUndefined();
	});

	it("clamps, keeps and round-trips what does something", () => {
		const once = settings({ cartoonMode: "ml", cartoonMlBlend: 2 });
		expect(once.cartoonMode).toBe("ml");
		expect(once.cartoonMlBlend).toBeUndefined();
		const partial = settings({ cartoonMode: "ml", cartoonMlBlend: 0.45 });
		expect(partial.cartoonMlBlend).toBe(0.45);
		expect(settings(partial)).toEqual(partial);
	});
});

describe("getWebcamMlTextureSize", () => {
	it("gives the model sides it can convolve", () => {
		for (const [width, height] of [
			[1280, 720],
			[640, 480],
			[1920, 1080],
			[480, 640],
		]) {
			const texture = getWebcamMlTextureSize({ sourceWidth: width, sourceHeight: height })!;
			expect(texture.width % 8).toBe(0);
			expect(texture.height % 8).toBe(0);
			expect(texture.width).toBeLessThanOrEqual(512);
			expect(texture.height).toBeLessThanOrEqual(512);
			expect(texture.width / texture.height).toBeCloseTo(width / height, 1);
		}
	});

	it("measures the cropped part, not the whole frame", () => {
		const cropped = getWebcamMlTextureSize({
			sourceWidth: 1280,
			sourceHeight: 720,
			cropRegion: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
		})!;
		const whole = getWebcamMlTextureSize({ sourceWidth: 1280, sourceHeight: 720 })!;
		expect(cropped.height).toBeGreaterThan(whole.height);
	});

	it("refuses a source it cannot measure", () => {
		expect(getWebcamMlTextureSize({ sourceWidth: 0, sourceHeight: 720 })).toBeNull();
	});
});
