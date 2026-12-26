import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ userData: "", requests: 0 }));

vi.mock("electron", () => ({
	app: { getPath: () => state.userData },
	session: { fromPartition: () => ({ setProxy: vi.fn() }) },
	net: {
		request: () => {
			state.requests += 1;
			const request = Object.assign(new EventEmitter(), {
				abort: vi.fn(),
				end() {
					queueMicrotask(() => {
						const response = Object.assign(
							Readable.from([Buffer.from("not the model")]),
							{ statusCode: 200, headers: {} },
						);
						request.emit("response", response);
					});
				},
			});
			return request;
		},
	},
}));

import {
	assertWebcamCartoonModel,
	deleteWebcamCartoonModel,
	downloadWebcamCartoonModel,
	getWebcamCartoonModelStatus,
	WEBCAM_CARTOON_MODEL,
} from "./cartoonModel";

const sender = () =>
	({ isDestroyed: () => false, send: vi.fn() }) as unknown as Electron.WebContents;
const directory = () => path.join(state.userData, "webcam-cartoon", WEBCAM_CARTOON_MODEL.id);
const modelFile = () => path.join(directory(), WEBCAM_CARTOON_MODEL.fileName);

async function createInstalledModel() {
	await fs.mkdir(directory(), { recursive: true });
	await fs.writeFile(
		path.join(directory(), "qurirecord-model.json"),
		JSON.stringify({ id: WEBCAM_CARTOON_MODEL.id, verified: true }),
	);
	// A sparse file proves the length contract without allocating the weights.
	const handle = await fs.open(modelFile(), "w");
	await handle.truncate(WEBCAM_CARTOON_MODEL.size);
	await handle.close();
}

beforeEach(async () => {
	vi.stubEnv("https_proxy", "http://test-proxy.invalid");
	state.userData = await fs.mkdtemp(path.join(os.tmpdir(), "qurirecord-cartoon-model-test-"));
	state.requests = 0;
});
afterEach(async () => {
	vi.unstubAllEnvs();
	await fs.rm(state.userData, { recursive: true, force: true });
});

describe("webcam cartoon model installation", () => {
	it("pins a licence-bound model that is never shipped with the app", () => {
		expect(WEBCAM_CARTOON_MODEL.url.startsWith("https://")).toBe(true);
		expect(WEBCAM_CARTOON_MODEL.sha256).toMatch(/^[0-9a-f]{64}$/);
		expect(WEBCAM_CARTOON_MODEL.license).toContain("non-commercial");
		expect(WEBCAM_CARTOON_MODEL.author).toBeTruthy();
	});

	it("reports a missing model rather than offering a partial one", async () => {
		expect(await getWebcamCartoonModelStatus()).toEqual({
			success: true,
			exists: false,
			path: null,
		});
		await createInstalledModel();
		expect(await getWebcamCartoonModelStatus()).toEqual({
			success: true,
			exists: true,
			path: modelFile(),
		});
	});

	it("rejects an unverified or short installation", async () => {
		await createInstalledModel();
		await expect(assertWebcamCartoonModel()).resolves.toBe(modelFile());
		await fs.truncate(modelFile(), 128);
		await expect(assertWebcamCartoonModel()).rejects.toThrow("incomplete");
		await fs.writeFile(
			path.join(directory(), "qurirecord-model.json"),
			JSON.stringify({ id: "something-else", verified: true }),
		);
		await expect(assertWebcamCartoonModel()).rejects.toThrow("outdated");
	});

	it("fails loudly on a wrong download and leaves nothing behind", async () => {
		const pending = downloadWebcamCartoonModel(sender());
		await expect(deleteWebcamCartoonModel()).rejects.toThrow("download");
		await expect(pending).rejects.toThrow("integrity check");
		expect(await getWebcamCartoonModelStatus()).toEqual({
			success: true,
			exists: false,
			path: null,
		});
		expect(await fs.readdir(path.dirname(directory()))).toEqual([]);
	});

	it("reuses a ready model without reaching the network", async () => {
		await createInstalledModel();
		const first = sender();
		const second = sender();
		expect(
			await Promise.all([
				downloadWebcamCartoonModel(first),
				downloadWebcamCartoonModel(second),
			]),
		).toEqual([modelFile(), modelFile()]);
		expect(state.requests).toBe(0);
		expect(first.send).toHaveBeenCalledWith("webcam-cartoon-model-download-progress", {
			status: "downloaded",
			progress: 100,
			path: modelFile(),
		});
	});

	it("deletes only its own installation", async () => {
		await createInstalledModel();
		await fs.writeFile(path.join(state.userData, "keep.txt"), "other user data");
		await deleteWebcamCartoonModel();
		expect(await getWebcamCartoonModelStatus()).toEqual({
			success: true,
			exists: false,
			path: null,
		});
		expect(await fs.readFile(path.join(state.userData, "keep.txt"), "utf8")).toBe(
			"other user data",
		);
	});
});
