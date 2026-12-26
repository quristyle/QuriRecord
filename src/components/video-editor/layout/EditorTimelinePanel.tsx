import { type RefObject, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { CaretUpIcon } from "@/components/ui/icons";
import { useScopedT } from "@/contexts/I18nContext";
import { useStableCallback } from "@/lib/useStableCallback";
import type { useVideoEditorAudio } from "../audio/useVideoEditorAudio";
import { retimeCaptionFragment } from "../captionTimeline";
import type { useAnnotationRegionCommands } from "../hooks/useAnnotationRegionCommands";
import type { useAudioRegionCommands } from "../hooks/useAudioRegionCommands";
import type { useCaptionCommands } from "../hooks/useCaptionCommands";
import type { useClipRegionCommands } from "../hooks/useClipRegionCommands";
import type { useEditorPlaybackControls } from "../hooks/useEditorPlaybackControls";
import type { useTimelineProjection } from "../hooks/useTimelineProjection";
import type { useZoomRegionCommands } from "../hooks/useZoomRegionCommands";
import type { useAppearanceState } from "../state/useAppearanceState";
import type { useTimelineState } from "../state/useTimelineState";
import type { ZoomPresentationOptions } from "../timeline/core/zoomPresentation";
import type { TimelineMenuHistory } from "../timeline/TimelineContextMenu";
import TimelineEditor, { type TimelineEditorHandle } from "../timeline/TimelineEditor";
import {
	getCompactTimelineMinHeightPx,
	TIMELINE_COMPACT_TRACK_LIMIT,
	TIMELINE_PANEL_BOTTOM_PADDING_PX,
} from "../timeline/timelineLayout";
import type { VideoPlaybackRef } from "../VideoPlayback";
import {
	addWebcamHiddenRange,
	projectWebcamHiddenRanges,
	removeWebcamHiddenRange,
	replaceWebcamHiddenRange,
	retimeWebcamHiddenFragment,
	webcamHideSpanToSource,
} from "../webcamHiddenRanges";

type Props = {
	history: TimelineMenuHistory;
	zoomPresentationOptions?: ZoomPresentationOptions;
	panelRef?: RefObject<HTMLDivElement | null>;
	timelineRef: RefObject<TimelineEditorHandle | null>;
	onTimelineZoomPositionChange: (position: number | null) => void;
	getAnnotationPlacement?: VideoPlaybackRef["getAnnotationPlacement"];
	timeline: ReturnType<typeof useTimelineState>;
	appearance: ReturnType<typeof useAppearanceState>;
	projection: ReturnType<typeof useTimelineProjection>;
	playback: ReturnType<typeof useEditorPlaybackControls>;
	audio: ReturnType<typeof useVideoEditorAudio>;
	zoomCommands: ReturnType<typeof useZoomRegionCommands>;
	clipCommands: ReturnType<typeof useClipRegionCommands>;
	audioCommands: ReturnType<typeof useAudioRegionCommands>;
	captionCommands: ReturnType<typeof useCaptionCommands>;
	annotationCommands: ReturnType<typeof useAnnotationRegionCommands>;
	videoPath: string | null;
	videoSourcePath: string | null;
	cursorTelemetrySourcePath: string | null;
	normalizedCursorTelemetry: ReturnType<typeof useTimelineState>["cursorTelemetry"];
	currentTime: number;
	handleSelectAnnotation: (id: string | null) => void;
	onDuplicateSelectedRegion: () => void;
	onCopySelectedRegion: () => boolean;
	onPasteCopiedRegion: () => boolean;
};

export function EditorTimelinePanel(props: Props) {
	const t = useScopedT("editor");
	const [expandRequested, setExpandRequested] = useState(false);
	const [trackCount, setTrackCount] = useState(0);
	const canExpand = trackCount > TIMELINE_COMPACT_TRACK_LIMIT;
	const expanded = canExpand && expandRequested;
	const toggleLabel = expanded
		? t("timeline.collapse", "Collapse Timeline")
		: t("timeline.expand", "Expand Timeline");
	const {
		timelineRef,
		timeline,
		appearance,
		projection,
		playback,
		audio,
		zoomCommands,
		clipCommands,
		audioCommands,
		captionCommands,
		annotationCommands,
		videoPath,
		videoSourcePath,
		cursorTelemetrySourcePath,
		normalizedCursorTelemetry,
		currentTime,
		handleSelectAnnotation,
	} = props;

	// These read currentTime, which advances every animation frame during playback.
	// Passed inline they would rebuild the timeline's selection and span-change
	// handlers each frame and re-render every block below; pinned identities let
	// the memoized timeline rows sit out playback entirely.
	const onCaptionSpanChange = useStableCallback(
		(id: string, span: { start: number; end: number }) => {
			const fragment = projection.effectiveCaptionRegions.find((cue) => cue.id === id);
			if (!fragment) return;
			captionCommands.handleCaptionRetime(
				fragment.sourceCueId,
				retimeCaptionFragment(fragment, span),
			);
		},
	);
	const onSelectCaption = useStableCallback((id: string | null) => {
		const fragment = projection.effectiveCaptionRegions.find((cue) => cue.id === id);
		captionCommands.handleSelectCaption(fragment?.sourceCueId ?? null);
		if (fragment) playback.handleTimelineSeek(fragment.startMs / 1000);
	});
	const onCaptionDelete = useStableCallback((id: string) => {
		const fragment = projection.effectiveCaptionRegions.find((cue) => cue.id === id);
		if (fragment) captionCommands.handleCaptionDelete(fragment.sourceCueId);
	});
	const webcam = appearance.webcam;
	const webcamHiddenFragments = useMemo(
		() => projectWebcamHiddenRanges(webcam.hiddenRanges, timeline.clipRegions),
		[webcam.hiddenRanges, timeline.clipRegions],
	);
	const webcamHiddenRegions = useMemo(
		() =>
			webcamHiddenFragments.map(({ id, startMs, endMs }) => ({
				id,
				startMs,
				endMs,
			})),
		[webcamHiddenFragments],
	);
	const onWebcamHiddenAdded = useStableCallback((span: { start: number; end: number }) => {
		const range = webcamHideSpanToSource(span, timeline.clipRegions);
		if (!range) return;
		appearance.setWebcam((current) => ({
			...current,
			hiddenRanges: addWebcamHiddenRange(current.hiddenRanges, range),
		}));
	});
	const onWebcamHiddenSpanChange = useStableCallback(
		(id: string, span: { start: number; end: number }) => {
			const fragment = webcamHiddenFragments.find((item) => item.id === id);
			if (!fragment) return;
			appearance.setWebcam((current) => ({
				...current,
				hiddenRanges: replaceWebcamHiddenRange(
					current.hiddenRanges,
					fragment.index,
					retimeWebcamHiddenFragment(fragment, span),
				),
			}));
		},
	);
	const onWebcamHiddenDelete = useStableCallback((id: string) => {
		const fragment = webcamHiddenFragments.find((item) => item.id === id);
		if (!fragment) return;
		appearance.setWebcam((current) => ({
			...current,
			hiddenRanges: removeWebcamHiddenRange(current.hiddenRanges, fragment.index),
		}));
	});
	const onAnnotationAdded = useStableCallback(
		(
			span: { start: number; end: number },
			trackIndex?: number,
			type?: Parameters<typeof annotationCommands.handleAnnotationAdded>[2],
			placement?: Parameters<typeof annotationCommands.handleAnnotationAdded>[3],
		) =>
			annotationCommands.handleAnnotationAdded(
				span,
				trackIndex,
				type,
				placement ?? props.getAnnotationPlacement?.() ?? undefined,
			),
	);
	const onSelectAnnotation = useStableCallback((id: string | null) => {
		handleSelectAnnotation(id);
		const region = timeline.annotationRegions.find((region) => region.id === id);
		if (region && (currentTime * 1000 < region.startMs || currentTime * 1000 >= region.endMs)) {
			playback.handleTimelineSeek(
				(region.startMs + Math.min(1, (region.endMs - region.startMs) / 2)) / 1000,
			);
		}
	});

	return (
		<div
			ref={props.panelRef}
			tabIndex={-1}
			data-timeline-panel
			data-expanded={expanded || undefined}
			className="relative outline-none flex flex-shrink-0 flex-col bg-transparent px-4 motion-height [--timeline-controls-height:0px] has-[[data-source-track-controls]]:[--timeline-controls-height:36px]"
			style={{
				// The 16% is the lane area; the bottom padding sits on top of it, so
				// index.html's .boot-timeline and EditorLoadingSkeleton carry the same
				// offset and move with TIMELINE_PANEL_BOTTOM_PADDING_PX.
				height: expanded ? "48%" : `calc(16% + ${TIMELINE_PANEL_BOTTOM_PADDING_PX}px)`,
				minHeight: `calc(${getCompactTimelineMinHeightPx(trackCount)}px + var(--timeline-controls-height))`,
				maxHeight: expanded ? "100%" : 240,
				paddingBottom: TIMELINE_PANEL_BOTTOM_PADDING_PX,
			}}
		>
			{canExpand ? (
				<Button
					type="button"
					variant="ghost"
					size="icon"
					className="absolute top-0 left-1/2 z-40 h-5 w-10 -translate-x-1/2 -translate-y-1/2 border border-separator bg-editor-bg text-muted-foreground motion-enter"
					title={toggleLabel}
					aria-label={toggleLabel}
					aria-expanded={expanded}
					onClick={() => setExpandRequested(!expanded)}
				>
					<CaretUpIcon className="motion-caret size-3" aria-hidden="true" />
				</Button>
			) : null}
			<TimelineEditor
				history={props.history}
				zoomPresentationOptions={props.zoomPresentationOptions}
				ref={timelineRef}
				onTimelineZoomPositionChange={props.onTimelineZoomPositionChange}
				videoDuration={projection.timelineDuration}
				sourceDuration={projection.sourceDuration}
				currentTime={currentTime}
				playheadTime={projection.timelinePlayheadTime}
				onSeek={playback.handleTimelineSeek}
				onHoverSeek={playback.handleTimelineHover}
				videoPath={videoPath}
				videoSourcePath={videoSourcePath}
				cursorTelemetrySourcePath={cursorTelemetrySourcePath}
				cursorTelemetry={normalizedCursorTelemetry}
				zoomRegions={timeline.zoomRegions}
				onZoomAdded={zoomCommands.handleZoomAdded}
				onZoomSuggested={zoomCommands.handleZoomSuggested}
				onZoomSpanChange={zoomCommands.handleZoomSpanChange}
				onZoomDelete={zoomCommands.handleZoomDelete}
				onDuplicateSelectedRegion={props.onDuplicateSelectedRegion}
				onCopySelectedRegion={props.onCopySelectedRegion}
				onPasteCopiedRegion={props.onPasteCopiedRegion}
				onClearZooms={zoomCommands.handleClearZooms}
				selectedZoomId={timeline.selectedZoomId}
				onSelectZoom={zoomCommands.handleSelectZoom}
				trimRegions={timeline.trimRegions}
				clipRegions={timeline.clipRegions}
				onClipSplit={clipCommands.handleClipSplit}
				onClipMerge={clipCommands.handleClipMerge}
				canMergeClips={clipCommands.canMergeClips}
				onClipDelete={clipCommands.handleClipDelete}
				onClipSpanChange={clipCommands.handleClipSpanChange}
				selectedClipId={timeline.selectedClipId}
				onSelectClip={clipCommands.handleSelectClip}
				audioRegions={timeline.audioRegions}
				onAudioAdded={audioCommands.handleAudioAdded}
				onAudioSpanChange={audioCommands.handleAudioSpanChange}
				onAudioDelete={audioCommands.handleAudioDelete}
				selectedAudioId={timeline.selectedAudioId}
				onSelectAudio={audioCommands.handleSelectAudio}
				captionRegions={projection.effectiveCaptionRegions}
				onCaptionSpanChange={onCaptionSpanChange}
				selectedCaptionId={
					projection.effectiveCaptionRegions.find(
						(cue) =>
							cue.sourceCueId === timeline.selectedCaptionId &&
							currentTime * 1000 >= cue.startMs &&
							currentTime * 1000 < cue.endMs,
					)?.id ??
					projection.effectiveCaptionRegions.find(
						(cue) => cue.sourceCueId === timeline.selectedCaptionId,
					)?.id ??
					null
				}
				onSelectCaption={onSelectCaption}
				onCaptionDelete={onCaptionDelete}
				onCaptionAdded={captionCommands.handleCaptionAdded}
				captionsEnabled={timeline.autoCaptionSettings.enabled}
				webcamHiddenRegions={webcamHiddenRegions}
				webcamLaneEnabled={Boolean(webcam.enabled && webcam.sourcePath)}
				onWebcamHiddenAdded={onWebcamHiddenAdded}
				onWebcamHiddenSpanChange={onWebcamHiddenSpanChange}
				onWebcamHiddenDelete={onWebcamHiddenDelete}
				captionQuickAddEnabled={timeline.autoCaptionSettings.timelineQuickAdd}
				annotationRegions={timeline.annotationRegions}
				onAnnotationAdded={onAnnotationAdded}
				onMultipleAnnotationsAdded={annotationCommands.handleMultipleAnnotationsAdded}
				onAnnotationSpanChange={annotationCommands.handleAnnotationSpanChange}
				onAnnotationDelete={annotationCommands.handleAnnotationDelete}
				selectedAnnotationId={timeline.selectedAnnotationId}
				onSelectAnnotation={onSelectAnnotation}
				onTrackCountChange={setTrackCount}
				showSourceAudioTrack={timeline.clipRegions.some((clip) => clip.showSourceAudio)}
				sourceAudioResourceVersion={timeline.sourceAudioFallbackRefreshKey}
				sourceAudioTrackSettings={audio.getSourceAudioTrackSettingsForClip(
					timeline.selectedClipId,
				)}
				getSourceAudioTrackSettingsForClip={audio.getSourceAudioTrackSettingsForClip}
				onSelectedClipSourceAudioTrackVolumeChange={
					audio.onSelectedClipSourceAudioTrackVolumeChange
				}
				onSourceAudioAvailabilityChange={timeline.setHasClipSourceAudio}
				onSourceAudioTracksMetaChange={audio.onSourceAudioTracksMetaChange}
			/>
		</div>
	);
}
