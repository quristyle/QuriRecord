import type { CropRegion } from "@/components/video-editor/types";
import { getWebcamCropSourceRect } from "@/components/video-editor/webcamOverlay";

/**
 * AnimeGANv3 is fully convolutional but only keeps its look at or above the size
 * its author's own inference uses, and every side has to be a multiple of eight.
 */
const SIZE_STEP = 8;
const SHORT_SIDE = 256;
const MAX_SIDE = 512;

export interface WebcamMlTextureSize {
	width: number;
	height: number;
}

function toStep(value: number): number {
	return Math.max(SIZE_STEP, Math.round(value / SIZE_STEP) * SIZE_STEP);
}

/**
 * How large to run the model for one camera frame. The whole source is stylised,
 * as the shader does, because the mask and the crop are applied downstream.
 */
export function getWebcamMlTextureSize(options: {
	sourceWidth: number;
	sourceHeight: number;
	/** Omit when the source is already cropped. */
	cropRegion?: Partial<CropRegion> | null;
}): WebcamMlTextureSize | null {
	const { sourceWidth, sourceHeight } = options;
	if (!(sourceWidth > 0) || !(sourceHeight > 0)) return null;
	const { sw, sh } = getWebcamCropSourceRect(options.cropRegion, sourceWidth, sourceHeight);
	const visible = Math.min(sw, sh);
	if (!(visible > 0)) return null;

	const scale = Math.min(SHORT_SIDE / visible, MAX_SIDE / Math.max(sourceWidth, sourceHeight));
	return {
		width: Math.min(MAX_SIDE, toStep(sourceWidth * scale)),
		height: Math.min(MAX_SIDE, toStep(sourceHeight * scale)),
	};
}

export interface WebcamMlRenderOptions {
	source: CanvasImageSource | VideoFrame;
	sourceWidth: number;
	sourceHeight: number;
	texture: WebcamMlTextureSize;
	/** One draws the model's frame alone; below that the camera shows through. */
	blend: number;
	/**
	 * What makes this frame different from the last. Repeating it asks for nothing,
	 * which is what keeps a paused preview from restyling its own redraw forever.
	 */
	requestKey?: string;
}

type Staged = {
	width: number;
	height: number;
	image: ImageData;
	blend: number;
};

export type WebcamMlToonPassCreation =
	| { pass: WebcamMlToonPass; error?: undefined }
	| { pass: null; error: string };

/**
 * Runs the camera through the downloaded model and hands the result to the same
 * compositor the shader feeds. Inference lives in the main process, so a frame
 * crosses as raw RGBA and comes back the same way.
 */
export class WebcamMlToonPass {
	/** A paused preview has nothing scheduled to pick the finished frame up. */
	onFrame: (() => void) | null = null;

	private output: HTMLCanvasElement | null = null;
	private outputCtx: CanvasRenderingContext2D | null = null;
	private scratch: HTMLCanvasElement | null = null;
	private scratchCtx: CanvasRenderingContext2D | null = null;
	private staging: HTMLCanvasElement | null = null;
	private stagingCtx: CanvasRenderingContext2D | null = null;
	private width = 0;
	private height = 0;
	private inFlight: Promise<void> | null = null;
	private requestedKey: string | null = null;
	private ready = false;
	private destroyed = false;

	static async create(): Promise<WebcamMlToonPassCreation> {
		const api = typeof window === "undefined" ? undefined : window.electronAPI;
		if (!api?.prepareWebcamCartoonSession) {
			return { pass: null, error: "The cartoon model runs only in the desktop app." };
		}
		try {
			const result = await api.prepareWebcamCartoonSession();
			if (!result.success) {
				return { pass: null, error: result.error ?? "The cartoon model could not load." };
			}
		} catch (error) {
			return { pass: null, error: error instanceof Error ? error.message : String(error) };
		}
		return { pass: new WebcamMlToonPass() };
	}

	/** The last frame the model finished, or null while none has come back. */
	get frame(): HTMLCanvasElement | null {
		return this.ready && !this.destroyed ? this.output : null;
	}

	/**
	 * The preview's path: never waits. A frame staged while the model is still busy
	 * is dropped, and the last one it finished keeps being drawn in its place.
	 */
	render(options: WebcamMlRenderOptions): HTMLCanvasElement | null {
		const repeat = options.requestKey !== undefined && options.requestKey === this.requestedKey;
		if (this.inFlight || repeat) return this.frame;
		const staged = this.stage(options);
		if (staged) {
			this.requestedKey = options.requestKey ?? null;
			this.inFlight = this.infer(staged)
				.catch(() => undefined)
				.finally(() => {
					this.inFlight = null;
				});
		}
		return this.frame;
	}

	/**
	 * The export's path: the frame being written has to be the frame the model saw,
	 * so this waits, and a failure is raised rather than quietly left un-cartooned.
	 */
	async renderAwaited(options: WebcamMlRenderOptions): Promise<HTMLCanvasElement> {
		const staged = this.stage(options);
		if (!staged) throw new Error("The camera frame could not be staged for the cartoon model.");
		await this.infer(staged);
		const frame = this.frame;
		if (!frame) throw new Error("The cartoon model returned no frame.");
		return frame;
	}

	destroy(): void {
		this.destroyed = true;
		this.ready = false;
		this.onFrame = null;
		for (const canvas of [this.output, this.scratch, this.staging]) {
			if (canvas) {
				canvas.width = 0;
				canvas.height = 0;
			}
		}
		this.output = null;
		this.outputCtx = null;
		this.scratch = null;
		this.scratchCtx = null;
		this.staging = null;
		this.stagingCtx = null;
	}

	private resize(texture: WebcamMlTextureSize): boolean {
		if (this.width === texture.width && this.height === texture.height && this.stagingCtx) {
			return true;
		}
		const make = () => {
			const canvas = document.createElement("canvas");
			canvas.width = texture.width;
			canvas.height = texture.height;
			return canvas;
		};
		this.staging = make();
		this.output = make();
		this.scratch = make();
		this.stagingCtx = this.staging.getContext("2d", { willReadFrequently: true });
		this.outputCtx = this.output.getContext("2d");
		this.scratchCtx = this.scratch.getContext("2d");
		if (this.stagingCtx) {
			this.stagingCtx.imageSmoothingEnabled = true;
			this.stagingCtx.imageSmoothingQuality = "high";
		}
		this.width = texture.width;
		this.height = texture.height;
		// A new size invalidates the frame already drawn at the old one.
		this.ready = false;
		this.requestedKey = null;
		return Boolean(this.stagingCtx && this.outputCtx && this.scratchCtx);
	}

	private stage(options: WebcamMlRenderOptions): Staged | null {
		const { source, sourceWidth, sourceHeight, texture, blend } = options;
		if (this.destroyed || !(sourceWidth > 0) || !(sourceHeight > 0)) return null;
		if (!this.resize(texture)) return null;
		const ctx = this.stagingCtx;
		if (!ctx) return null;
		ctx.clearRect(0, 0, texture.width, texture.height);
		ctx.drawImage(
			source as CanvasImageSource,
			0,
			0,
			sourceWidth,
			sourceHeight,
			0,
			0,
			texture.width,
			texture.height,
		);
		return {
			width: texture.width,
			height: texture.height,
			image: ctx.getImageData(0, 0, texture.width, texture.height),
			blend: Math.min(1, Math.max(0, blend)),
		};
	}

	private async infer(staged: Staged): Promise<void> {
		const api = typeof window === "undefined" ? undefined : window.electronAPI;
		if (!api?.runWebcamCartoonFrame) throw new Error("The cartoon model is unavailable.");
		const result = await api.runWebcamCartoonFrame({
			width: staged.width,
			height: staged.height,
			pixels: new Uint8Array(staged.image.data.buffer),
		});
		if (!result.success || !result.pixels) {
			throw new Error(result.error ?? "The cartoon model could not draw this frame.");
		}
		if (this.destroyed) return;
		// A resize between the request and its answer leaves this frame the wrong size.
		if (staged.width !== this.width || staged.height !== this.height) return;
		const outputCtx = this.outputCtx;
		const scratchCtx = this.scratchCtx;
		if (!outputCtx || !scratchCtx) return;
		const stylised = new ImageData(
			new Uint8ClampedArray(result.pixels),
			staged.width,
			staged.height,
		);
		if (staged.blend >= 1) {
			outputCtx.putImageData(stylised, 0, 0);
		} else {
			scratchCtx.putImageData(stylised, 0, 0);
			outputCtx.putImageData(staged.image, 0, 0);
			outputCtx.globalAlpha = staged.blend;
			outputCtx.drawImage(this.scratch as HTMLCanvasElement, 0, 0);
			outputCtx.globalAlpha = 1;
		}
		this.ready = true;
		this.onFrame?.();
	}
}
