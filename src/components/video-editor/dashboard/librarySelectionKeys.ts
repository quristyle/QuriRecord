import { type RefObject, useEffect, useRef } from "react";

export type KeyEventLike = {
	key: string;
	code?: string;
	ctrlKey?: boolean;
	metaKey?: boolean;
	altKey?: boolean;
	shiftKey?: boolean;
};

const bare = (event: KeyEventLike) =>
	!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;

/** Mac laptops have no forward delete, so Backspace carries the same meaning there. */
const isEraseKey = (event: KeyEventLike) => event.key === "Delete" || event.key === "Backspace";

export function isLibraryDeleteKey(event: KeyEventLike) {
	return bare(event) && isEraseKey(event);
}

/**
 * The open card menu answers to D as well. `code` carries it because a Korean
 * (or any non-Latin) layout reports a different `key` for the same physical key.
 */
export function isMenuDeleteKey(event: KeyEventLike) {
	return (
		bare(event) &&
		(isEraseKey(event) || event.key.toLowerCase() === "d" || event.code === "KeyD")
	);
}

const NON_TEXT_INPUT_TYPES = new Set([
	"button",
	"checkbox",
	"color",
	"file",
	"image",
	"radio",
	"range",
	"reset",
	"submit",
]);

type TargetLike = {
	isContentEditable?: boolean;
	closest?: (selector: string) => { tagName?: string; type?: string } | null;
};

/**
 * Narrower than a plain `closest("input")`: a checkbox is an input too, and the
 * card's own selection control must not deafen the keys it exists to feed.
 */
export function isTextEntryTarget(target: unknown) {
	const element = target as TargetLike | null;
	if (!element || typeof element.closest !== "function") return false;
	if (element.isContentEditable) return true;
	const field = element.closest("input, textarea, select");
	if (!field) return false;
	if (String(field.tagName ?? "").toLowerCase() !== "input") return true;
	return !NON_TEXT_INPUT_TYPES.has(String(field.type ?? "text").toLowerCase());
}

/** A card's own menu owns the keys while it is open; so does any dialog above it. */
function reachesScope(scope: HTMLElement | null, target: EventTarget | null) {
	if (!scope) return false;
	if (!(target instanceof Element))
		return target === scope.ownerDocument || target === scope.ownerDocument.body;
	if (target.closest('[role="menu"], [role="listbox"], [role="menuitem"]')) return false;
	const dialog = scope.closest('[role="dialog"]');
	const targetDialog = target.closest('[role="dialog"]');
	return targetDialog ? targetDialog === dialog : target === scope.ownerDocument.body;
}

/** Keeps a callback current without resubscribing the listener on every render. */
function useLatest<T>(value: T) {
	const ref = useRef(value);
	ref.current = value;
	return ref;
}

export function useMenuDeleteKey({
	open,
	onDelete,
	onClose,
}: {
	open: boolean;
	onDelete?: () => void;
	onClose: () => void;
}) {
	const latest = useLatest({ onDelete, onClose });
	useEffect(() => {
		if (!open) return;
		function handle(event: KeyboardEvent) {
			const { onDelete, onClose } = latest.current;
			if (!onDelete || event.defaultPrevented || event.isComposing) return;
			if (!isMenuDeleteKey(event) || isTextEntryTarget(event.target)) return;
			// Take the key before the menu's type-ahead rather than let both run.
			event.preventDefault();
			event.stopPropagation();
			onClose();
			onDelete();
		}
		document.addEventListener("keydown", handle, true);
		return () => document.removeEventListener("keydown", handle, true);
	}, [open, latest]);
}

export function useLibrarySelectionKeys({
	scopeRef,
	enabled,
	paths,
	onDelete,
	onClear,
}: {
	scopeRef: RefObject<HTMLElement | null>;
	enabled: boolean;
	paths: string[];
	onDelete: (paths: string[]) => void;
	onClear: () => void;
}) {
	const latest = useLatest({ paths, onDelete, onClear });
	useEffect(() => {
		if (!enabled) return;
		function handle(event: KeyboardEvent) {
			if (event.defaultPrevented || event.isComposing) return;
			if (isTextEntryTarget(event.target)) return;
			if (!reachesScope(scopeRef.current, event.target)) return;
			const { paths, onDelete, onClear } = latest.current;
			if (isLibraryDeleteKey(event)) {
				if (!paths.length) return;
				event.preventDefault();
				onDelete(paths);
				return;
			}
			if (event.key === "Escape" && bare(event)) {
				event.preventDefault();
				event.stopPropagation();
				onClear();
			}
		}
		document.addEventListener("keydown", handle);
		return () => document.removeEventListener("keydown", handle);
	}, [enabled, latest, scopeRef]);
}
