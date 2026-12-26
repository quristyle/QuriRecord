import { describe, expect, it } from "vitest";
import {
	emptyLibrarySelection,
	hasSelectionModifier,
	type LibrarySelection,
	pruneLibrarySelection,
	selectionModifiers,
	selectLibraryItem,
} from "./librarySelection";
import { isLibraryDeleteKey, isMenuDeleteKey, isTextEntryTarget } from "./librarySelectionKeys";

const recent = ["/a", "/b", "/c", "/d", "/e"];
const byName = ["/e", "/d", "/c", "/b", "/a"];
const click = (
	selection: LibrarySelection,
	path: string,
	modifiers?: Parameters<typeof selectLibraryItem>[3],
	order: readonly string[] = recent,
) => selectLibraryItem(selection, order, path, modifiers);

describe("library selection", () => {
	it("picks and unpicks one item, and moves the anchor to it", () => {
		const one = click(emptyLibrarySelection, "/c");
		expect(one).toEqual({ paths: ["/c"], anchor: "/c" });
		expect(click(one, "/c")).toEqual({ paths: [], anchor: "/c" });
	});

	it("keeps a selection in the order the grid shows, not the order of clicking", () => {
		const picked = ["/d", "/a", "/c"].reduce(
			(selection, path) => click(selection, path, { toggle: true }),
			emptyLibrarySelection,
		);
		expect(picked.paths).toEqual(["/a", "/c", "/d"]);
	});

	it("extends a shift range from the anchor a ctrl-click left behind", () => {
		const anchored = click(emptyLibrarySelection, "/b", { toggle: true });
		const ranged = click(anchored, "/d", { range: true });
		expect(ranged).toEqual({ paths: ["/b", "/c", "/d"], anchor: "/b" });
	});

	it("replaces the range on a plain shift-click and grows it with ctrl held", () => {
		const anchored = click(emptyLibrarySelection, "/c", { toggle: true });
		const wide = click(anchored, "/e", { range: true });
		expect(wide.paths).toEqual(["/c", "/d", "/e"]);
		// Shift alone re-draws the range from the same anchor; it does not accumulate.
		expect(click(wide, "/d", { range: true }).paths).toEqual(["/c", "/d"]);
		expect(click(wide, "/a", { range: true, toggle: true }).paths).toEqual([
			"/a",
			"/b",
			"/c",
			"/d",
			"/e",
		]);
	});

	it("extends backwards when the shift-click lands above the anchor", () => {
		const anchored = click(emptyLibrarySelection, "/d");
		expect(click(anchored, "/b", { range: true }).paths).toEqual(["/b", "/c", "/d"]);
	});

	it("draws a shift range through the order showing now, not the one it was anchored in", () => {
		const anchored = click(emptyLibrarySelection, "/b", { toggle: true });
		// A re-sort moves the anchor without clearing it; the range follows the new order.
		const ranged = click(anchored, "/d", { range: true }, byName);
		expect(ranged).toEqual({ paths: ["/d", "/c", "/b"], anchor: "/b" });
		expect(click(anchored, "/e", { range: true }, byName).paths).toEqual([
			"/e",
			"/d",
			"/c",
			"/b",
		]);
	});

	it("ignores a click on something the grid is not showing", () => {
		const picked = click(emptyLibrarySelection, "/c");
		expect(click(picked, "/zz")).toBe(picked);
	});

	it("falls back to a plain pick when there is no anchor to range from", () => {
		expect(click(emptyLibrarySelection, "/c", { range: true })).toEqual({
			paths: ["/c"],
			anchor: "/c",
		});
	});

	it("drops items and an anchor that a filter or a delete took away", () => {
		const picked = click(click(emptyLibrarySelection, "/b"), "/d", { range: true });
		const pruned = pruneLibrarySelection(picked, ["/a", "/c", "/d"]);
		expect(pruned).toEqual({ paths: ["/c", "/d"], anchor: null });
		expect(pruneLibrarySelection(pruned, ["/a", "/c", "/d"])).toBe(pruned);
	});

	it("reads modifiers off a click, Cmd included", () => {
		expect(selectionModifiers({ shiftKey: true })).toEqual({ range: true, toggle: false });
		expect(selectionModifiers({ metaKey: true })).toEqual({ range: false, toggle: true });
		expect(hasSelectionModifier(selectionModifiers({}))).toBe(false);
		expect(hasSelectionModifier(selectionModifiers({ ctrlKey: true }))).toBe(true);
	});
});

describe("deleting a library selection", () => {
	// The one test that stops this deleting the wrong project.
	it("hands the delete exactly the picked paths and nothing else", () => {
		const deleted: string[][] = [];
		const deleteEntries = (paths: string[]) => deleted.push(paths);
		let selection = click(emptyLibrarySelection, "/b", { toggle: true });
		selection = click(selection, "/d", { range: true });
		selection = click(selection, "/c", { toggle: true });
		const event = { key: "Delete" };
		if (isLibraryDeleteKey(event) && selection.paths.length) deleteEntries(selection.paths);
		expect(deleted).toEqual([["/b", "/d"]]);
		expect(recent.filter((path) => !deleted[0].includes(path))).toEqual(["/a", "/c", "/e"]);
	});

	it("answers Delete and Backspace, and only without modifiers", () => {
		expect(isLibraryDeleteKey({ key: "Delete" })).toBe(true);
		expect(isLibraryDeleteKey({ key: "Backspace" })).toBe(true);
		expect(isLibraryDeleteKey({ key: "d" })).toBe(false);
		expect(isLibraryDeleteKey({ key: "Delete", ctrlKey: true })).toBe(false);
		expect(isLibraryDeleteKey({ key: "Delete", shiftKey: true })).toBe(false);
	});

	it("adds D to the open card menu, by physical key so a Korean layout still fires", () => {
		expect(isMenuDeleteKey({ key: "d" })).toBe(true);
		expect(isMenuDeleteKey({ key: "D" })).toBe(true);
		expect(isMenuDeleteKey({ key: "ㅇ", code: "KeyD" })).toBe(true);
		expect(isMenuDeleteKey({ key: "Delete" })).toBe(true);
		// Other letters stay with the menu's own type-ahead.
		expect(isMenuDeleteKey({ key: "r", code: "KeyR" })).toBe(false);
		expect(isMenuDeleteKey({ key: "d", metaKey: true })).toBe(false);
	});

	it("stays out of the way while the user is typing, but not over a checkbox", () => {
		const target = (field: { tagName: string; type?: string } | null, editable = false) => ({
			isContentEditable: editable,
			closest: () => field,
		});
		expect(isTextEntryTarget(target({ tagName: "INPUT", type: "search" }))).toBe(true);
		expect(isTextEntryTarget(target({ tagName: "INPUT" }))).toBe(true);
		expect(isTextEntryTarget(target({ tagName: "TEXTAREA" }))).toBe(true);
		expect(isTextEntryTarget(target(null, true))).toBe(true);
		expect(isTextEntryTarget(target({ tagName: "INPUT", type: "checkbox" }))).toBe(false);
		expect(isTextEntryTarget(target(null))).toBe(false);
		expect(isTextEntryTarget(null)).toBe(false);
	});
});
