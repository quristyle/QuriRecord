import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { app, type WebContents } from "electron";
import { receiveCaptionDownload } from "../captions/modelDownloadTransport";

/**
 * AnimeGANv3's licence grants use, not redistribution, so the weights can only
 * arrive on the machine that runs them: never in the repository, the installer
 * or a release. The author's own words are shown before the download starts.
 */
export const WEBCAM_CARTOON_MODEL = {
	id: "animeganv3-hayao-36",
	fileName: "AnimeGANv3_Hayao_36.onnx",
	url: "https://github.com/TachibanaYoshino/AnimeGANv3/releases/download/v1.1.0/AnimeGANv3_Hayao_36.onnx",
	size: 4232723,
	sha256: "95ba7b219073fd5b12f569bc38056ffd3019cf4caf15b1feb9f73d1286c9f69d",
	title: "AnimeGANv3 (Hayao)",
	author: "Asher Chan (TachibanaYoshino)",
	projectUrl: "https://github.com/TachibanaYoshino/AnimeGANv3",
	licenseUrl: "https://github.com/TachibanaYoshino/AnimeGANv3?tab=readme-ov-file#scroll-license",
	license:
		"This repo is made freely available to academic and non-academic entities for " +
		"non-commercial purposes such as academic research, teaching, scientific publications. " +
		"Permission is granted to use the AnimeGANv3 given that you agree to my license terms. " +
		"Regarding the request for commercial use, please contact us via email to help you " +
		"obtain the authorization letter.",
} as const;

const READY_FILE = "qurirecord-model.json";

export type WebcamCartoonModelProgress = {
	status: "idle" | "downloading" | "downloaded" | "error";
	progress: number;
	path?: string | null;
	error?: string;
};

function modelDirectory(): string {
	return path.join(app.getPath("userData"), "webcam-cartoon", WEBCAM_CARTOON_MODEL.id);
}

export function getWebcamCartoonModelPath(): string {
	return path.join(modelDirectory(), WEBCAM_CARTOON_MODEL.fileName);
}

export function sendWebcamCartoonModelProgress(
	webContents: WebContents,
	payload: WebcamCartoonModelProgress,
): void {
	// A model download can outlive the window that started it.
	try {
		if (!webContents.isDestroyed()) {
			webContents.send("webcam-cartoon-model-download-progress", payload);
		}
	} catch {
		// Closing a renderer between the destruction check and send must not
		// interrupt the shared installation or other windows' progress events.
	}
}

/** Only a complete, verified installation is offered to the inference session. */
export async function assertWebcamCartoonModel(): Promise<string> {
	const directory = modelDirectory();
	const ready = JSON.parse(await fs.readFile(path.join(directory, READY_FILE), "utf8"));
	if (ready.id !== WEBCAM_CARTOON_MODEL.id || ready.verified !== true) {
		throw new Error(
			"The cartoon model is incomplete or outdated. Download it again in Webcam settings.",
		);
	}
	const file = getWebcamCartoonModelPath();
	const stat = await fs.stat(file);
	if (!stat.isFile() || stat.size !== WEBCAM_CARTOON_MODEL.size) {
		throw new Error("The cartoon model file is incomplete. Download the model again.");
	}
	return file;
}

export async function getWebcamCartoonModelStatus(): Promise<{
	success: true;
	exists: boolean;
	path: string | null;
}> {
	try {
		return { success: true, exists: true, path: await assertWebcamCartoonModel() };
	} catch {
		return { success: true, exists: false, path: null };
	}
}

async function downloadVerifiedModel(destination: string, onBytes: (bytes: number) => void) {
	await receiveCaptionDownload(WEBCAM_CARTOON_MODEL.url, 8, async (response) => {
		if (response.statusCode !== 200) {
			throw new Error(`Cartoon model download failed (HTTP ${response.statusCode}).`);
		}
		let received = 0;
		const hash = createHash("sha256");
		const verify = new Transform({
			transform(chunk: Buffer, _encoding, callback) {
				received += chunk.length;
				if (received > WEBCAM_CARTOON_MODEL.size) {
					callback(new Error("The cartoon model is larger than expected."));
					return;
				}
				hash.update(chunk);
				onBytes(received);
				callback(null, chunk);
			},
		});
		await pipeline(response, verify, createWriteStream(destination, { flags: "wx" }));
		if (
			received !== WEBCAM_CARTOON_MODEL.size ||
			hash.digest("hex") !== WEBCAM_CARTOON_MODEL.sha256
		) {
			// Garbage weights would still produce frames, so a mismatch has to stop here.
			throw new Error("The cartoon model failed its integrity check. Please try again.");
		}
	});
}

let activeDownload: Promise<string> | null = null;
let deleting = false;
const subscribers = new Set<WebContents>();
let lastProgress: WebcamCartoonModelProgress = { status: "idle", progress: 0, path: null };

function broadcast(payload: WebcamCartoonModelProgress) {
	lastProgress = payload;
	for (const subscriber of subscribers) {
		if (subscriber.isDestroyed()) subscribers.delete(subscriber);
		else sendWebcamCartoonModelProgress(subscriber, payload);
	}
}

export async function downloadWebcamCartoonModel(webContents: WebContents): Promise<string> {
	if (deleting)
		throw new Error("The cartoon model is being deleted. Try downloading again shortly.");
	subscribers.add(webContents);
	if (activeDownload) {
		sendWebcamCartoonModelProgress(webContents, lastProgress);
		return activeDownload;
	}
	// Assign the promise before the first filesystem operation can finish, so callers
	// from multiple editor windows share one installation and receive its progress.
	activeDownload = (async () => {
		const directory = modelDirectory();
		let staging: string | undefined;
		try {
			const existing = await getWebcamCartoonModelStatus();
			if (existing.exists && existing.path) {
				broadcast({ status: "downloaded", progress: 100, path: existing.path });
				return existing.path;
			}
			await fs.mkdir(path.dirname(directory), { recursive: true });
			staging = await fs.mkdtemp(`${directory}.download-`);
			broadcast({ status: "downloading", progress: 0, path: null });
			await downloadVerifiedModel(
				path.join(staging, WEBCAM_CARTOON_MODEL.fileName),
				(bytes) => {
					const progress = Math.min(
						99,
						Math.floor((bytes / WEBCAM_CARTOON_MODEL.size) * 100),
					);
					if (progress !== lastProgress.progress)
						broadcast({ status: "downloading", progress, path: null });
				},
			);
			await fs.writeFile(
				path.join(staging, READY_FILE),
				JSON.stringify({ id: WEBCAM_CARTOON_MODEL.id, verified: true }),
			);
			// No partially downloaded model is ever visible at the final path,
			// including after an interrupted installation.
			await fs.rm(directory, { recursive: true, force: true });
			await fs.rename(staging, directory);
			staging = undefined;
			const file = await assertWebcamCartoonModel();
			broadcast({ status: "downloaded", progress: 100, path: file });
			return file;
		} catch (error) {
			broadcast({ status: "error", progress: 0, path: null, error: String(error) });
			throw error;
		} finally {
			if (staging)
				await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
		}
	})();
	try {
		return await activeDownload;
	} finally {
		activeDownload = null;
		subscribers.clear();
	}
}

export async function deleteWebcamCartoonModel(): Promise<void> {
	if (activeDownload)
		throw new Error("Wait for the cartoon model download to finish before deleting it.");
	if (deleting) throw new Error("The cartoon model is already being deleted.");
	deleting = true;
	try {
		await fs.rm(modelDirectory(), { recursive: true, force: true });
	} finally {
		deleting = false;
	}
}
