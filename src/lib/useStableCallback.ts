import { useCallback, useInsertionEffect, useRef } from "react";

/**
 * A callback whose identity never changes while it always calls the latest
 * closure. Use it for event handlers that feed a context value or a `memo`d
 * subtree: a handler rebuilt every render makes the provider publish a new
 * value and re-renders every consumer, which is what makes a high-frequency
 * prop such as the playhead time cost a whole-subtree render per frame.
 *
 * Only for handlers that run after commit (DOM/dnd events, effects). It must
 * not be called during render, where the stored closure can still be stale.
 */
export function useStableCallback<Args extends unknown[], Result>(
	callback: (...args: Args) => Result,
): (...args: Args) => Result {
	const latest = useRef(callback);
	// Runs before layout effects, so every effect and event sees this render's closure.
	useInsertionEffect(() => {
		latest.current = callback;
	});
	return useCallback((...args: Args) => latest.current(...args), []);
}
