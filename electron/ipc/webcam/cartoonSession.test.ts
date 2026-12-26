import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
	app: { getPath: () => "/nonexistent-user-data" },
	session: { fromPartition: () => ({ setProxy: vi.fn() }) },
	net: { request: () => ({ on: vi.fn(), end: vi.fn(), abort: vi.fn() }) },
}));

import {
	assertWebcamCartoonFrame,
	runWebcamCartoonFrame,
	WEBCAM_CARTOON_MAX_SIZE,
} from "./cartoonSession";

const frame = (width: number, height: number, bytes = width * height * 4) => ({
	width,
	height,
	pixels: new Uint8Array(bytes),
});

describe("webcam cartoon inference guards", () => {
	it("accepts only sides the model can convolve", () => {
		expect(() => assertWebcamCartoonFrame(frame(256, 256))).not.toThrow();
		expect(() => assertWebcamCartoonFrame(frame(256, 456))).not.toThrow();
		expect(() => assertWebcamCartoonFrame(frame(255, 256))).toThrow("multiple of eight");
		expect(() => assertWebcamCartoonFrame(frame(0, 256))).toThrow("multiple of eight");
		expect(() => assertWebcamCartoonFrame(frame(WEBCAM_CARTOON_MAX_SIZE + 8, 256))).toThrow(
			"multiple of eight",
		);
	});

	it("refuses a frame that is not one RGBA pixel per sample", () => {
		expect(() => assertWebcamCartoonFrame(frame(256, 256, 256 * 256 * 3))).toThrow("RGBA");
	});

	it("raises rather than returning an un-cartooned frame when the model is absent", async () => {
		await expect(runWebcamCartoonFrame(frame(256, 256))).rejects.toThrow();
	});
});
