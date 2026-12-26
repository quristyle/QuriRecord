/**
 * Bulk annotation entry: one pasted block of text becomes one annotation per
 * piece. The separator is the user's choice because the same block can be a
 * script (sentences), a list (lines) or a hand-written row (pipes).
 */
export type MultiAnnotationSeparator = "period" | "newline" | "pipe";

export const MULTI_ANNOTATION_SEPARATORS: MultiAnnotationSeparator[] = [
	"newline",
	"period",
	"pipe",
];

const SEPARATOR_PATTERN: Record<MultiAnnotationSeparator, RegExp> = {
	// Both the ASCII and the CJK full stop, so a Korean or Japanese script splits
	// the same way an English one does.
	period: /[.。]+/,
	newline: /\r\n|[\n\r]/,
	pipe: /\|/,
};

/** Pieces in input order, trimmed, with blanks dropped. */
export function splitMultiAnnotationText(
	text: string,
	separator: MultiAnnotationSeparator,
): string[] {
	if (typeof text !== "string") return [];
	return text
		.split(SEPARATOR_PATTERN[separator])
		.map((piece) => piece.trim())
		.filter((piece) => piece.length > 0);
}

export type AnnotationSpan = { startMs: number; endMs: number };

/**
 * Spans for pieces that share one lane: the whole timeline cut into equal
 * parts. Boundaries are rounded once and shared, so the parts tile the
 * timeline with no gap and no overlap even when the division is uneven.
 */
export function distributeAnnotationSpans(count: number, totalMs: number): AnnotationSpan[] {
	if (!Number.isFinite(count) || count < 1) return [];
	if (!Number.isFinite(totalMs) || totalMs <= 0) return [];
	const pieces = Math.floor(count);
	const bounds: number[] = [];
	for (let i = 0; i <= pieces; i++) bounds.push(Math.round((i * totalMs) / pieces));
	const spans: AnnotationSpan[] = [];
	for (let i = 0; i < pieces; i++) {
		// A timeline shorter than the piece count would collapse parts onto a
		// single millisecond; keep them at least 1ms long so each stays grabbable.
		const startMs = Math.min(bounds[i], Math.max(0, totalMs - 1));
		const endMs = Math.max(bounds[i + 1], startMs + 1);
		spans.push({ startMs, endMs: Math.min(endMs, totalMs) });
	}
	return spans;
}
