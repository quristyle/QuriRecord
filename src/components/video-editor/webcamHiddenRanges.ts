import {
	type ClipRegion,
	findClipAtTimelineTime,
	getClipSourceEndMs,
	getClipSourceStartMs,
	sortClipRegions,
} from "./types";

export interface WebcamTimeRange {
	startMs: number;
	endMs: number;
}

/** A hidden range clipped to one clip, placed on the timeline for display. */
export interface WebcamHiddenFragment {
	id: string;
	/** Position in the normalized hidden-range list, which is what edits address. */
	index: number;
	startMs: number;
	endMs: number;
	clip: ClipRegion;
	sourceRange: WebcamTimeRange;
}

/** Shortest span a hidden range may be dragged or resized down to. */
export const MIN_WEBCAM_HIDDEN_RANGE_MS = 100;
export const DEFAULT_WEBCAM_HIDDEN_RANGE_MS = 2000;

function safeClipSpeed(clip: ClipRegion): number {
	return Number.isFinite(clip.speed) && clip.speed > 0 ? clip.speed : 1;
}

/**
 * Sorted, non-overlapping ranges, or undefined when nothing is hidden so a
 * project that never used the feature keeps its shape on disk.
 */
export function normalizeWebcamHiddenRanges(
	ranges: readonly Partial<WebcamTimeRange>[] | undefined,
): WebcamTimeRange[] | undefined {
	if (!Array.isArray(ranges)) return undefined;
	const sorted = ranges
		.filter(
			(range): range is WebcamTimeRange =>
				Number.isFinite(range?.startMs) &&
				Number.isFinite(range?.endMs) &&
				(range.endMs as number) > Math.max(0, range.startMs as number),
		)
		.map(({ startMs, endMs }) => ({
			startMs: Math.max(0, Math.round(startMs)),
			endMs: Math.round(endMs),
		}))
		.filter(({ startMs, endMs }) => endMs > startMs)
		.sort((left, right) => left.startMs - right.startMs);

	const merged: WebcamTimeRange[] = [];
	for (const range of sorted) {
		const previous = merged[merged.length - 1];
		// Touching ranges describe one hole; keeping them apart would only make
		// the lane show a seam the viewer never sees.
		if (previous && range.startMs <= previous.endMs) {
			previous.endMs = Math.max(previous.endMs, range.endMs);
			continue;
		}
		merged.push({ ...range });
	}
	return merged.length > 0 ? merged : undefined;
}

export function isWebcamHiddenAtSourceTime(
	ranges: readonly WebcamTimeRange[] | undefined,
	sourceTimeMs: number,
): boolean {
	return Boolean(
		ranges?.some(({ startMs, endMs }) => sourceTimeMs >= startMs && sourceTimeMs < endMs),
	);
}

export function addWebcamHiddenRange(
	ranges: readonly WebcamTimeRange[] | undefined,
	range: WebcamTimeRange,
): WebcamTimeRange[] | undefined {
	return normalizeWebcamHiddenRanges([...(ranges ?? []), range]);
}

export function removeWebcamHiddenRange(
	ranges: readonly WebcamTimeRange[] | undefined,
	index: number,
): WebcamTimeRange[] | undefined {
	return normalizeWebcamHiddenRanges((ranges ?? []).filter((_, at) => at !== index));
}

export function replaceWebcamHiddenRange(
	ranges: readonly WebcamTimeRange[] | undefined,
	index: number,
	next: WebcamTimeRange,
): WebcamTimeRange[] | undefined {
	const current = ranges ?? [];
	if (index < 0 || index >= current.length) return addWebcamHiddenRange(current, next);
	return normalizeWebcamHiddenRanges(current.map((range, at) => (at === index ? next : range)));
}

/** Source ranges carried onto the timeline, cut at the clips that play them. */
export function projectWebcamHiddenRanges(
	ranges: readonly WebcamTimeRange[] | undefined,
	clips: readonly ClipRegion[],
): WebcamHiddenFragment[] {
	if (!ranges?.length) return [];
	return sortClipRegions([...clips]).flatMap((clip) => {
		const sourceStart = getClipSourceStartMs(clip);
		const sourceEnd = getClipSourceEndMs(clip);
		const speed = safeClipSpeed(clip);
		return ranges.flatMap((range, index) => {
			const start = Math.max(range.startMs, sourceStart);
			const end = Math.min(range.endMs, sourceEnd);
			if (start >= end) return [];
			return [
				{
					id: JSON.stringify(["webcam-hidden", index, clip.id]),
					index,
					startMs: Math.round(clip.startMs + (start - sourceStart) / speed),
					endMs: Math.round(clip.startMs + (end - sourceStart) / speed),
					clip,
					sourceRange: range,
				},
			];
		});
	});
}

/**
 * Where a hide span added at `startMs` would land on the timeline, clamped to the
 * clip under it so the span never covers footage the author cannot see it over.
 */
export function resolveWebcamHideSpanAtMs(
	startMs: number,
	clips: readonly ClipRegion[],
	totalMs: number,
): { start: number; end: number } | null {
	if (totalMs <= 0) return null;
	const start = Math.max(0, Math.min(Math.round(startMs), totalMs));
	const clip = findClipAtTimelineTime(start, [...clips]);
	const limit = Math.min(clip?.endMs ?? totalMs, totalMs);
	const end = Math.min(start + DEFAULT_WEBCAM_HIDDEN_RANGE_MS, limit);
	return end - start >= MIN_WEBCAM_HIDDEN_RANGE_MS ? { start, end } : null;
}

function clipSpanToSource(clip: ClipRegion, timeMs: number): number {
	const speed = safeClipSpeed(clip);
	return Math.round(
		getClipSourceStartMs(clip) +
			(Math.max(clip.startMs, Math.min(clip.endMs, timeMs)) - clip.startMs) * speed,
	);
}

/** A span added on the timeline, read back as the source times it covers. */
export function webcamHideSpanToSource(
	span: { start: number; end: number },
	clips: readonly ClipRegion[],
): WebcamTimeRange | null {
	const clip = findClipAtTimelineTime(Math.round(span.start), [...clips]);
	// Before the editor builds its first clip the two axes are the same thing.
	const startMs = clip ? clipSpanToSource(clip, span.start) : Math.round(span.start);
	const endMs = clip ? clipSpanToSource(clip, span.end) : Math.round(span.end);
	return endMs > startMs ? { startMs, endMs } : null;
}

/**
 * A fragment only covers the part of its range that falls inside one clip, so an
 * edge the drag left alone must keep the stored time rather than the cut one.
 */
export function retimeWebcamHiddenFragment(
	fragment: WebcamHiddenFragment,
	span: { start: number; end: number },
): WebcamTimeRange {
	const startMs =
		Math.round(span.start) === fragment.startMs
			? fragment.sourceRange.startMs
			: clipSpanToSource(fragment.clip, span.start);
	const endMs =
		Math.round(span.end) === fragment.endMs
			? fragment.sourceRange.endMs
			: clipSpanToSource(fragment.clip, span.end);
	return endMs > startMs
		? { startMs, endMs }
		: { startMs, endMs: startMs + MIN_WEBCAM_HIDDEN_RANGE_MS };
}
