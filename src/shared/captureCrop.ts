/** A part of the recorded frame, as fractions of its width and height. */
export type CaptureCropRegion = {
	x: number;
	y: number;
	width: number;
	height: number;
};

function fraction(value: unknown): number | null {
	if (typeof value !== "number" || !Number.isFinite(value)) return null;
	return Math.min(Math.max(value, 0), 1);
}

/** Reads a crop from untrusted input; the whole frame counts as no crop. */
export function normalizeCaptureCropRegion(value: unknown): CaptureCropRegion | null {
	if (!value || typeof value !== "object") return null;
	const candidate = value as Record<string, unknown>;
	const x = fraction(candidate.x);
	const y = fraction(candidate.y);
	const width = fraction(candidate.width);
	const height = fraction(candidate.height);
	if (x === null || y === null || width === null || height === null) return null;
	if (!(width > 0) || !(height > 0)) return null;
	if (x + width > 1 || y + height > 1) return null;
	if (x === 0 && y === 0 && width === 1 && height === 1) return null;
	return { x, y, width, height };
}

/** Whether two crops (either of them absent) mean the same thing. */
export function sameCaptureCropRegion(a: unknown, b: unknown): boolean {
	const left = normalizeCaptureCropRegion(a);
	const right = normalizeCaptureCropRegion(b);
	if (!left || !right) return left === right;
	return (
		left.x === right.x &&
		left.y === right.y &&
		left.width === right.width &&
		left.height === right.height
	);
}
