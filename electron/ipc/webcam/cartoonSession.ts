import { createRequire } from "node:module";
import { assertWebcamCartoonModel } from "./cartoonModel";

/**
 * AnimeGANv3 is fully convolutional: it accepts any size whose sides are a
 * multiple of eight, and the reference inference never goes below 256 because
 * the style falls apart on smaller input.
 */
export const WEBCAM_CARTOON_SIZE_STEP = 8;
export const WEBCAM_CARTOON_MAX_SIZE = 512;

type OrtTensor = { data: Float32Array; dims: readonly number[] };
type OrtSession = {
	inputNames: string[];
	outputNames: string[];
	run(feeds: Record<string, OrtTensor>): Promise<Record<string, OrtTensor>>;
	release?(): Promise<void>;
};
type Ort = {
	InferenceSession: {
		create(path: string, options: Record<string, unknown>): Promise<OrtSession>;
	};
	Tensor: new (type: "float32", data: Float32Array, dims: number[]) => OrtTensor;
};

const nodeRequire = createRequire(import.meta.url);

export type WebcamCartoonFrame = { width: number; height: number; pixels: Uint8Array };

type Loaded = { ort: Ort; session: OrtSession; provider: "webgpu" | "cpu" };

let loading: Promise<Loaded> | null = null;
let loaded: Loaded | null = null;

function loadRuntime(): Ort {
	try {
		return nodeRequire("onnxruntime-node") as Ort;
	} catch (error) {
		throw new Error(
			`The bundled cartoon runtime could not load (${process.platform}/${process.arch}). Reinstall QuriRecord. ${error instanceof Error ? error.message : String(error)}`,
		);
	}
}

async function createSession(): Promise<Loaded> {
	const modelPath = await assertWebcamCartoonModel();
	const ort = loadRuntime();
	const failures: string[] = [];
	// Native Dawn, so WebGPU here needs none of the Chromium flags the renderer's
	// WebGPU does. CPU is three to five times slower but always there.
	for (const provider of ["webgpu", "cpu"] as const) {
		try {
			const session = await ort.InferenceSession.create(modelPath, {
				executionProviders: [provider],
				graphOptimizationLevel: "all",
			});
			return { ort, session, provider };
		} catch (error) {
			failures.push(`${provider}: ${error instanceof Error ? error.message : error}`);
		}
	}
	throw new Error(`No execution provider could run the cartoon model. ${failures.join(" | ")}`);
}

export async function prepareWebcamCartoonSession(): Promise<{ provider: "webgpu" | "cpu" }> {
	loading ??= createSession().then(
		(result) => {
			loaded = result;
			return result;
		},
		(error) => {
			loading = null;
			throw error;
		},
	);
	return { provider: (await loading).provider };
}

export async function disposeWebcamCartoonSession(): Promise<void> {
	const current = loaded;
	loading = null;
	loaded = null;
	await current?.session.release?.().catch(() => undefined);
}

export function assertWebcamCartoonFrame(frame: WebcamCartoonFrame): void {
	const { width, height, pixels } = frame;
	const sized = (value: number) =>
		Number.isInteger(value) &&
		value >= WEBCAM_CARTOON_SIZE_STEP &&
		value % WEBCAM_CARTOON_SIZE_STEP === 0 &&
		value <= WEBCAM_CARTOON_MAX_SIZE;
	if (!sized(width) || !sized(height)) {
		throw new Error("The cartoon model needs frame sides that are a multiple of eight.");
	}
	if (pixels.length !== width * height * 4) {
		throw new Error("The cartoon frame does not hold one RGBA pixel per sample.");
	}
}

/** One RGBA frame in, one stylised RGBA frame of the same size out. */
export async function runWebcamCartoonFrame(frame: WebcamCartoonFrame): Promise<Uint8Array> {
	assertWebcamCartoonFrame(frame);
	await prepareWebcamCartoonSession();
	const current = loaded;
	if (!current) throw new Error("The cartoon model session is not available.");
	const { width, height, pixels } = frame;
	const samples = width * height;
	const input = new Float32Array(samples * 3);
	for (let i = 0; i < samples; i++) {
		input[i * 3] = pixels[i * 4] / 127.5 - 1;
		input[i * 3 + 1] = pixels[i * 4 + 1] / 127.5 - 1;
		input[i * 3 + 2] = pixels[i * 4 + 2] / 127.5 - 1;
	}
	const tensor = new current.ort.Tensor("float32", input, [1, height, width, 3]);
	const output = await current.session.run({ [current.session.inputNames[0]]: tensor });
	const result = output[current.session.outputNames[0]];
	if (!result || result.data.length !== samples * 3) {
		throw new Error("The cartoon model returned a frame of an unexpected shape.");
	}
	const rgba = new Uint8Array(samples * 4);
	for (let i = 0; i < samples; i++) {
		for (let channel = 0; channel < 3; channel++) {
			const value = (result.data[i * 3 + channel] + 1) * 127.5;
			rgba[i * 4 + channel] = value < 0 ? 0 : value > 255 ? 255 : value;
		}
		// The camera frame is opaque; the mask and the soft border come later.
		rgba[i * 4 + 3] = 255;
	}
	return rgba;
}
