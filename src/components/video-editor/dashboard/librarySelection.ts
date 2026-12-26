/** Which library items are picked, and where a shift-range grows from. */
export type LibrarySelection = {
	paths: string[];
	/** A ctrl-click or a plain pick moves the anchor; a shift-range leaves it alone. */
	anchor: string | null;
};

export type SelectionModifiers = {
	/** Shift: extend from the anchor. */
	range?: boolean;
	/** Ctrl or Cmd: add or drop one item without disturbing the rest. */
	toggle?: boolean;
};

export const emptyLibrarySelection: LibrarySelection = { paths: [], anchor: null };

export function selectionModifiers(event: {
	shiftKey?: boolean;
	ctrlKey?: boolean;
	metaKey?: boolean;
}): SelectionModifiers {
	return { range: Boolean(event.shiftKey), toggle: Boolean(event.ctrlKey || event.metaKey) };
}

export function hasSelectionModifier(modifiers: SelectionModifiers) {
	return Boolean(modifiers.range || modifiers.toggle);
}

/** Selections read back in the order the grid shows, so a re-sort cannot scramble them. */
const inVisibleOrder = (paths: Iterable<string>, order: readonly string[]) => {
	const picked = new Set(paths);
	return order.filter((path) => picked.has(path));
};

export function selectLibraryItem(
	selection: LibrarySelection,
	order: readonly string[],
	path: string,
	modifiers: SelectionModifiers = {},
): LibrarySelection {
	const index = order.indexOf(path);
	if (index < 0) return selection;
	const anchorIndex = selection.anchor === null ? -1 : order.indexOf(selection.anchor);
	if (modifiers.range && anchorIndex >= 0) {
		const [from, to] = anchorIndex <= index ? [anchorIndex, index] : [index, anchorIndex];
		const range = order.slice(from, to + 1);
		return {
			// Shift alone replaces the range; ctrl+shift grows what is already picked.
			paths: inVisibleOrder(modifiers.toggle ? [...selection.paths, ...range] : range, order),
			anchor: selection.anchor,
		};
	}
	const picked = new Set(selection.paths);
	if (picked.has(path)) picked.delete(path);
	else picked.add(path);
	return { paths: inVisibleOrder(picked, order), anchor: path };
}

/** Filters and folders hide items; a selection must never outlive what the grid shows. */
export function pruneLibrarySelection(
	selection: LibrarySelection,
	order: readonly string[],
): LibrarySelection {
	const known = new Set(order);
	const paths = selection.paths.filter((path) => known.has(path));
	const anchor = selection.anchor && known.has(selection.anchor) ? selection.anchor : null;
	return paths.length === selection.paths.length && anchor === selection.anchor
		? selection
		: { paths, anchor };
}
