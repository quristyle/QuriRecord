import { describe, expect, it } from "vitest";

import { getFinalMacCompanionAudioPath } from "./macCompanionAudio";

describe("mac companion audio paths", () => {
	it("preserves the helper's AAC container extension", () => {
		expect(
			getFinalMacCompanionAudioPath(
				"/Users/egg/QuriRecord/recording-1.mp4",
				"/Users/egg/QuriRecord/recording-1.mic.m4a",
				"mic",
			),
		).toBe("/Users/egg/QuriRecord/recording-1.mic.m4a");
	});

	it("preserves legacy sidecar extensions instead of renaming bytes", () => {
		expect(
			getFinalMacCompanionAudioPath(
				"/Users/egg/QuriRecord/recording-1.mp4",
				"/tmp/qurirecord-native.system.webm",
				"system",
			),
		).toBe("/Users/egg/QuriRecord/recording-1.system.webm");
	});

	it("keeps dotted directories when the video path has no extension", () => {
		expect(
			getFinalMacCompanionAudioPath(
				"/Users/egg/QuriRecord.videos/recording-1",
				"/tmp/qurirecord-native.mic.m4a",
				"mic",
			),
		).toBe("/Users/egg/QuriRecord.videos/recording-1.mic.m4a");
	});
});
