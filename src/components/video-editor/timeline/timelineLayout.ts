/** The ruler band (18) plus the gap to the first lane (2). */
export const TIMELINE_AXIS_HEIGHT_PX = 20;
/** A compact lane holds a 24px block — Item.tsx's MIN_BLOCK_HEIGHT_PX, the
    interaction floor — plus 2px so neighbouring lanes stay distinguishable.
    This cannot go lower without shrinking a drag target below 24px. */
export const TIMELINE_ROW_MIN_HEIGHT_PX = 26;
/** The height an expanded lane takes, the clip lane included. Blocks paint at
    85% of it, so 36 leaves a 30px block: still clear of the 24px floor, and
    the shortest the filmstrip's head thumbnail stays legible at. */
export const TIMELINE_CLIP_ROW_HEIGHT_PX = 36;
export const TIMELINE_COMPACT_TRACK_LIMIT = 4;
export const TIMELINE_PANEL_BOTTOM_PADDING_PX = 4;
/** The axis plus a clip lane and two compact lanes (20 + 36 + 2 * 26 + 6 gaps
    + 4 padding). Shorter than this the panel saves nothing a track can use. */
export const TIMELINE_PANEL_FLOOR_PX = 118;

function normalizeRowCount(rowCount: number) {
	if (!Number.isFinite(rowCount)) {
		return 0;
	}

	return Math.max(0, Math.floor(rowCount));
}

export function getTimelineRowsMinHeightPx(rowCount: number) {
	const count = normalizeRowCount(rowCount);
	// Two lanes fit at full height. With more lanes, only the last hovered track is full height.
	return count
		? TIMELINE_CLIP_ROW_HEIGHT_PX +
				(count === 2 ? 2 : count - 1) * TIMELINE_ROW_MIN_HEIGHT_PX +
				count * 2
		: 0;
}

export function getTimelineContentMinHeightPx(rowCount: number) {
	return TIMELINE_AXIS_HEIGHT_PX + getTimelineRowsMinHeightPx(rowCount);
}

export function getCompactTimelineMinHeightPx(rowCount: number) {
	const compactRowCount = Math.min(TIMELINE_COMPACT_TRACK_LIMIT, normalizeRowCount(rowCount));
	return Math.max(
		TIMELINE_PANEL_FLOOR_PX,
		getTimelineContentMinHeightPx(compactRowCount) + TIMELINE_PANEL_BOTTOM_PADDING_PX,
	);
}
