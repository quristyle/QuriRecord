import { DEFAULT_WEBCAM_ROUNDNESS, DEFAULT_WEBCAM_SIZE } from "@/components/video-editor/types";
import { getSceneEffectMetrics } from "@/components/video-editor/videoPlayback/sceneEffects";
import {
	getWebcamMediaTargetTimeSeconds,
	isWebcamVisibleAtSourceTime,
	webcamReferenceSeconds,
} from "@/components/video-editor/videoPlayback/webcamSync";
import { planWebcamImage } from "@/components/video-editor/webcamCartoon";
import { getWebcamEdgeFeatherPixels } from "@/components/video-editor/webcamEdgeFeather";
import {
	getCropMatchedWebcamHeightPercent,
	getWebcamCornerRadiusPx,
	getWebcamOverlayDimensionsPx,
	getWebcamOverlayPosition,
	scaleWebcamOverlayPixels,
} from "@/components/video-editor/webcamOverlay";
import { drawBlurredBackground } from "./backgroundBlur";
import type { LegacyFrameRendererContext } from "./legacyFrameRendererContext";
import { configureHighQuality2DContext } from "./legacyFrameRendererContext";
import { getWebcamMlTextureSize } from "./webcamMlToonPass";
import { getWebcamToonTextureSize } from "./webcamToonPass";

export async function compositeWithShadows(
	context: Pick<
		LegacyFrameRendererContext,
		| "compositeCanvas"
		| "compositeCtx"
		| "app"
		| "config"
		| "backgroundSprite"
		| "shadowCanvas"
		| "shadowCtx"
		| "drawWebcamOverlay"
	>,
	includeWebcam: boolean = true,
	backgroundBlurCanvas?: HTMLCanvasElement,
): Promise<void> {
	if (!context.compositeCanvas || !context.compositeCtx || !context.app) return;

	const videoCanvas = context.app.canvas as HTMLCanvasElement;
	const ctx = context.compositeCtx;
	const w = context.compositeCanvas.width;
	const h = context.compositeCanvas.height;
	const sceneEffects = getSceneEffectMetrics({
		viewportWidth: w,
		backgroundBlur: context.config.backgroundBlur,
		shadowIntensity: context.config.showShadow ? context.config.shadowIntensity : 0,
	});

	// Clear composite canvas
	ctx.clearRect(0, 0, w, h);
	ctx.imageSmoothingEnabled = true;
	ctx.imageSmoothingQuality = "high";

	// Step 1: Draw background layer (with optional blur, not affected by zoom)
	if (context.backgroundSprite) {
		const bgCanvas = context.backgroundSprite;

		if (sceneEffects.backgroundBlurPx > 0) {
			drawBlurredBackground(
				ctx,
				bgCanvas,
				sceneEffects.backgroundBlurPx,
				backgroundBlurCanvas,
			);
		} else {
			ctx.drawImage(bgCanvas, 0, 0, w, h);
		}
	} else {
		console.warn("[FrameRenderer] No background sprite found during compositing!");
	}

	// Draw video layer with shadows on top of background
	if (
		context.config.showShadow &&
		context.config.shadowIntensity > 0 &&
		context.shadowCanvas &&
		context.shadowCtx
	) {
		const shadowCtx = context.shadowCtx;
		shadowCtx.clearRect(0, 0, w, h);
		shadowCtx.imageSmoothingEnabled = true;
		shadowCtx.imageSmoothingQuality = "high";
		shadowCtx.save();

		shadowCtx.filter = sceneEffects.shadowFilter;
		shadowCtx.drawImage(videoCanvas, 0, 0, w, h);
		shadowCtx.restore();
		ctx.drawImage(context.shadowCanvas, 0, 0, w, h);
	} else {
		ctx.drawImage(videoCanvas, 0, 0, w, h);
	}

	if (includeWebcam) await context.drawWebcamOverlay(ctx, w, h);
}

export async function drawWebcamOverlay(
	context: Pick<
		LegacyFrameRendererContext,
		| "config"
		| "webcamDecodedFrame"
		| "webcamForwardFrameSource"
		| "webcamVideoElement"
		| "currentVideoTime"
		| "webcamMotionBlur"
		| "webcamFrameCacheCanvas"
		| "lastSyncedWebcamTime"
		| "webcamFrameCacheCtx"
		| "animationState"
		| "webcamMotionTimeMs"
		| "webcamToonPass"
		| "webcamMlPass"
	>,
	ctx: CanvasRenderingContext2D,
	width: number,
	height: number,
): Promise<void> {
	const webcam = context.config.webcam;
	const webcamShape = webcam?.shape ?? "squircle";
	const webcamDecodedFrame = context.webcamDecodedFrame;
	const webcamVideo = context.webcamVideoElement;
	if (
		!webcam?.enabled ||
		!isWebcamVisibleAtSourceTime(webcam, context.currentVideoTime) ||
		(!webcamDecodedFrame && !webcamVideo)
	) {
		context.webcamMotionBlur.reset();
		return;
	}

	const hasCachedWebcamFrame = Boolean(
		context.webcamFrameCacheCanvas &&
			context.webcamFrameCacheCanvas.width > 0 &&
			context.webcamFrameCacheCanvas.height > 0,
	);
	const hasLiveWebcamFrame = webcamDecodedFrame
		? webcamDecodedFrame.displayWidth > 0 && webcamDecodedFrame.displayHeight > 0
		: Boolean(
				webcamVideo &&
					webcamVideo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
					webcamVideo.videoWidth > 0 &&
					webcamVideo.videoHeight > 0,
			);
	if (!hasLiveWebcamFrame && !hasCachedWebcamFrame) {
		context.webcamMotionBlur.reset();
		return;
	}

	const expectedWebcamTargetTime = getWebcamMediaTargetTimeSeconds({
		currentTime: webcamReferenceSeconds(
			webcam.loop,
			context.currentVideoTime,
			context.webcamMotionTimeMs / 1000,
		),
		webcamDuration:
			webcamVideo?.duration ??
			(webcam.loop ? context.webcamForwardFrameSource?.duration : undefined),
		timeOffsetMs: webcam.timeOffsetMs,
		loop: webcam.loop,
	});

	const canRefreshCache =
		hasLiveWebcamFrame &&
		context.lastSyncedWebcamTime !== null &&
		Math.abs(context.lastSyncedWebcamTime - expectedWebcamTargetTime) <= 0.02 &&
		(webcamDecodedFrame
			? true
			: Boolean(
					webcamVideo &&
						!webcamVideo.seeking &&
						Math.abs(webcamVideo.currentTime - expectedWebcamTargetTime) <= 0.02 &&
						webcamVideo.videoWidth > 0 &&
						webcamVideo.videoHeight > 0,
				));

	if (canRefreshCache) {
		const liveFrameWidth = webcamDecodedFrame?.displayWidth ?? webcamVideo?.videoWidth ?? 0;
		const liveFrameHeight = webcamDecodedFrame?.displayHeight ?? webcamVideo?.videoHeight ?? 0;
		if (
			!context.webcamFrameCacheCanvas ||
			context.webcamFrameCacheCanvas.width !== liveFrameWidth ||
			context.webcamFrameCacheCanvas.height !== liveFrameHeight
		) {
			context.webcamFrameCacheCanvas = document.createElement("canvas");
			context.webcamFrameCacheCanvas.width = liveFrameWidth;
			context.webcamFrameCacheCanvas.height = liveFrameHeight;
			context.webcamFrameCacheCtx = configureHighQuality2DContext(
				context.webcamFrameCacheCanvas.getContext("2d"),
			);
		}

		context.webcamFrameCacheCtx?.clearRect(
			0,
			0,
			context.webcamFrameCacheCanvas!.width,
			context.webcamFrameCacheCanvas!.height,
		);
		context.webcamFrameCacheCtx?.drawImage(
			webcamDecodedFrame ?? webcamVideo!,
			0,
			0,
			context.webcamFrameCacheCanvas!.width,
			context.webcamFrameCacheCanvas!.height,
		);
	}

	const webcamFrameSource =
		context.webcamFrameCacheCanvas ??
		(hasLiveWebcamFrame ? (webcamDecodedFrame ?? webcamVideo) : null);
	if (!webcamFrameSource) {
		return;
	}

	const sourceWidth =
		("displayWidth" in webcamFrameSource
			? webcamFrameSource.displayWidth
			: "videoWidth" in webcamFrameSource
				? webcamFrameSource.videoWidth
				: webcamFrameSource.width) || 1;
	const sourceHeight =
		("displayHeight" in webcamFrameSource
			? webcamFrameSource.displayHeight
			: "videoHeight" in webcamFrameSource
				? webcamFrameSource.videoHeight
				: webcamFrameSource.height) || sourceWidth;
	const margin = scaleWebcamOverlayPixels(webcam.margin ?? 24, width);
	const widthPercent = webcam.width ?? webcam.size ?? DEFAULT_WEBCAM_SIZE;
	const heightPercent = getCropMatchedWebcamHeightPercent(
		widthPercent,
		webcam.height ?? webcam.size ?? DEFAULT_WEBCAM_SIZE,
		sourceWidth,
		sourceHeight,
		webcam.cropRegion,
		webcamShape,
	);
	const dimensions = getWebcamOverlayDimensionsPx({
		shape: webcamShape,
		containerWidth: width,
		containerHeight: height,
		widthPercent,
		heightPercent,
		margin,
		zoomScale: context.animationState.appliedScale || 1,
		reactToZoom: webcam.reactToZoom ?? true,
	});
	const { x, y } = getWebcamOverlayPosition({
		containerWidth: width,
		containerHeight: height,
		width: dimensions.width,
		height: dimensions.height,
		margin,
		positionPreset: webcam.positionPreset ?? webcam.corner,
		positionX: webcam.positionX ?? 1,
		positionY: webcam.positionY ?? 1,
		legacyCorner: webcam.corner,
	});
	const radius = getWebcamCornerRadiusPx(
		webcam.roundness ?? DEFAULT_WEBCAM_ROUNDNESS,
		dimensions.width,
		dimensions.height,
		webcamShape,
	);
	// The shader repeats the grade on its own samples and the model carries none,
	// so the plan hands the camera to exactly one of the three and grades it once.
	const plan = planWebcamImage(webcam, {
		shader: context.webcamToonPass !== null,
		ml: context.webcamMlPass !== null,
	});
	const mlTexture =
		plan.ml && context.webcamMlPass
			? getWebcamMlTextureSize({
					sourceWidth,
					sourceHeight,
					cropRegion: webcam.cropRegion,
				})
			: null;
	// Awaited, not dropped: the frame written has to be the frame the model saw.
	const mlCanvas =
		plan.ml && mlTexture
			? await context.webcamMlPass?.renderAwaited({
					source: webcamFrameSource,
					sourceWidth,
					sourceHeight,
					texture: mlTexture,
					blend: plan.ml.blend,
				})
			: null;
	const toonTexture = plan.toon
		? getWebcamToonTextureSize({
				sourceWidth,
				sourceHeight,
				cropRegion: webcam.cropRegion,
				displayShortSide: Math.min(dimensions.width, dimensions.height),
			})
		: null;
	const toonCanvas =
		plan.toon && toonTexture
			? context.webcamToonPass?.render({
					source: webcamFrameSource,
					sourceWidth,
					sourceHeight,
					texture: toonTexture,
					toon: { ...plan.toon, size: toonTexture.size },
				})
			: null;
	// The model leaves no grade of its own, so the plan's filter lands once, here.
	const cartoonCanvas = mlCanvas ?? toonCanvas;
	const camera = cartoonCanvas
		? {
				source: cartoonCanvas as CanvasImageSource,
				sourceWidth: cartoonCanvas.width,
				sourceHeight: cartoonCanvas.height,
				colorFilter: plan.colorFilter,
			}
		: {
				source: webcamFrameSource,
				sourceWidth,
				sourceHeight,
				colorFilter: planWebcamImage(webcam, { shader: false, ml: false }).colorFilter,
			};
	// Keep fractional layout coordinates in one backing store; rounding a small
	// bubble canvas and stretching it back shifts the clipped video at the edge.
	const overlay = context.webcamMotionBlur.render({
		renderStill: true,
		edgeFeatherPx: getWebcamEdgeFeatherPixels(webcam.previewFrame, width),
		...camera,
		layout: { x, y, ...dimensions, radius },
		shape: webcamShape,
		timeMs: context.webcamMotionTimeMs,
		playing: true,
		amount: context.config.zoomMotionBlur ?? 0,
		cropRegion: webcam.cropRegion,
		mirror: webcam.mirror,
		shadow: webcam.shadow ?? 0,
	});
	if (overlay) {
		ctx.drawImage(overlay.canvas, overlay.x, overlay.y);
	}
}
