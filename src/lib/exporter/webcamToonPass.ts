import { Application, Sprite, Texture } from "pixi.js";
import type { CropRegion } from "@/components/video-editor/types";
import { getWebcamCropSourceRect } from "@/components/video-editor/webcamOverlay";
import {
	destroyPixiApplication,
	initializePixiApplicationWithTimeout,
} from "@/lib/pixiApplicationLifecycle";
import { ToonFilter } from "./toonFilter";
import { type ToonSettings, resolveToonPlan, toonUniformValues } from "./toonShading";

const INIT_TIMEOUT_MS = 8_000;

/**
 * Texture sizes are quantised so a zoom does not reallocate one every frame. The
 * look does not step with them: the shader scales its radii by `size`, so a wider
 * texture draws wider lines that land on the same number of screen pixels.
 */
const TEXTURE_SIZE_STEP = 64;
const MIN_TEXTURE_SIZE = 128;
const MAX_TEXTURE_SIZE = 1024;

export interface WebcamToonTextureSize {
	width: number;
	height: number;
	/** Shorter side of the part the bubble shows, which is what `setToon` wants. */
	size: number;
}

/**
 * How large to draw the camera for one toon pass. The shader measures in texels,
 * so a picture drawn far from its on-screen size gets lines to match the texture
 * rather than the bubble.
 */
export function getWebcamToonTextureSize(options: {
	sourceWidth: number;
	sourceHeight: number;
	/** Omit when the source is already cropped. */
	cropRegion?: Partial<CropRegion> | null;
	/** Shorter side the bubble shows the camera at, in output pixels. */
	displayShortSide: number;
}): WebcamToonTextureSize | null {
	const { sourceWidth, sourceHeight, displayShortSide } = options;
	if (!(sourceWidth > 0) || !(sourceHeight > 0) || !Number.isFinite(displayShortSide)) {
		return null;
	}
	const { sw, sh } = getWebcamCropSourceRect(options.cropRegion, sourceWidth, sourceHeight);
	const visible = Math.min(sw, sh);
	if (!(visible > 0)) return null;

	const size = Math.min(
		MAX_TEXTURE_SIZE,
		Math.max(
			MIN_TEXTURE_SIZE,
			Math.ceil(Math.max(0, displayShortSide) / TEXTURE_SIZE_STEP) * TEXTURE_SIZE_STEP,
		),
	);
	const scale = size / visible;
	return {
		width: Math.max(1, Math.round(sourceWidth * scale)),
		height: Math.max(1, Math.round(sourceHeight * scale)),
		size,
	};
}

export interface WebcamToonRenderOptions {
	source: CanvasImageSource | VideoFrame;
	sourceWidth: number;
	sourceHeight: number;
	texture: WebcamToonTextureSize;
	toon: ToonSettings;
}

/**
 * Draws the camera through ToonFilter into its own canvas, so a DOM `<video>` or a
 * decoded frame can be cartooned before the shared 2D compositor masks and shades it.
 */
export class WebcamToonPass {
	private constructor(
		private readonly app: Application,
		private readonly sprite: Sprite,
		private readonly filter: ToonFilter,
	) {}

	// Pixi's own video source would try to drive the <video> it was handed, which
	// the preview and the exporter already seek themselves. Staging the frame on a
	// 2D canvas keeps that control where it is and sizes the texture exactly.
	private staging: HTMLCanvasElement | null = null;
	private stagingCtx: CanvasRenderingContext2D | null = null;
	private appliedToon = "";
	private width = 0;
	private height = 0;
	private destroyed = false;

	static async create(): Promise<WebcamToonPass | null> {
		const failures: string[] = [];
		for (const preference of ["webgl", "webgpu"] as const) {
			const app = new Application();
			try {
				await initializePixiApplicationWithTimeout(
					app,
					{
						width: MIN_TEXTURE_SIZE,
						height: MIN_TEXTURE_SIZE,
						backgroundAlpha: 0,
						antialias: false,
						failIfMajorPerformanceCaveat: false,
						resolution: 1,
						autoDensity: false,
						// The compositor copies this canvas after render(); without
						// this the browser may have discarded it by then.
						preserveDrawingBuffer: true,
						preference,
						autoStart: false,
						sharedTicker: false,
					},
					INIT_TIMEOUT_MS,
					preference,
				);
			} catch (error) {
				failures.push(`${preference}: ${error instanceof Error ? error.message : error}`);
				destroyPixiApplication(app, "webcam cartoon pass initialization");
				continue;
			}
			const filter = new ToonFilter();
			const sprite = new Sprite();
			sprite.filters = [filter];
			app.stage.addChild(sprite);
			return new WebcamToonPass(app, sprite, filter);
		}
		console.warn(
			`[WebcamToonPass] No renderer for the cartoon filter. ${failures.join(" | ")}`,
		);
		return null;
	}

	/** The cartooned frame, or null when nothing could be drawn. */
	render(options: WebcamToonRenderOptions): HTMLCanvasElement | null {
		const { source, sourceWidth, sourceHeight, texture, toon } = options;
		if (this.destroyed || !(sourceWidth > 0) || !(sourceHeight > 0)) return null;

		if (this.width !== texture.width || this.height !== texture.height) {
			// A fresh canvas rather than a resized one, so no texture can still be
			// holding the old dimensions of this one.
			const staging = document.createElement("canvas");
			staging.width = texture.width;
			staging.height = texture.height;
			const previous = this.sprite.texture;
			this.releaseStaging();
			this.staging = staging;
			this.stagingCtx = staging.getContext("2d");
			if (this.stagingCtx) {
				this.stagingCtx.imageSmoothingEnabled = true;
				this.stagingCtx.imageSmoothingQuality = "high";
			}
			this.sprite.texture = Texture.from(staging);
			if (previous !== Texture.EMPTY) previous.destroy(true);
			this.app.renderer.resize(texture.width, texture.height);
			this.width = texture.width;
			this.height = texture.height;
		}
		if (!this.stagingCtx) return null;

		this.stagingCtx.clearRect(0, 0, texture.width, texture.height);
		this.stagingCtx.drawImage(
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
		this.sprite.texture.source.update();
		this.sprite.position.set(0, 0);

		// One string per setting set, so the uniforms are written on a change only.
		const key = JSON.stringify(toonUniformValues(resolveToonPlan(toon)));
		if (this.appliedToon !== key) {
			this.filter.setToon(toon);
			this.appliedToon = key;
		}
		if (!this.filter.enabled) return null;

		this.app.render();
		return this.app.canvas;
	}

	destroy(): void {
		if (this.destroyed) return;
		this.destroyed = true;
		const texture = this.sprite.texture;
		this.sprite.filters = [];
		this.filter.destroy();
		if (texture !== Texture.EMPTY) texture.destroy(true);
		destroyPixiApplication(this.app, "webcam cartoon pass");
		this.releaseStaging();
	}

	private releaseStaging(): void {
		if (this.staging) {
			this.staging.width = 0;
			this.staging.height = 0;
		}
		this.staging = null;
		this.stagingCtx = null;
	}
}
