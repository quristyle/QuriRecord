import { ipcMain } from "electron";
import { nativeT } from "../../nativeI18n";
import type { SourceListPickResult } from "../../sourceListPicker";
import {
	closeCapturePickerWindows,
	createCapturePickerWindows,
	getCapturePickerWindows,
	isCapturePickerWebContents,
} from "../../windows";
import { listCapturePickerWindows } from "../capturePickerSources";
import { validateCaptureSource } from "../captureSelection";
import { stopWindowBoundsCapture } from "../cursor/bounds";
import {
	createAreaSource,
	createCropRegionForArea,
	createWindowSource,
	normalizeCapturePick,
	supportsAreaCapture,
	supportsPortalAreaCrop,
} from "../sourceArea";
import { isCursorCaptureActive, setSelectedSource } from "../state";
import type { CapturePick, CapturePickerWindow, SelectedSource } from "../types";
import { getScreen } from "../utils";
import { resizeCaptureWindow } from "../windowResize";
import {
	getScreenSourceIdForDisplay,
	isLikelyLinuxWaylandSession,
	LINUX_PORTAL_SCREEN_SOURCE_ID,
} from "./sourceMapping";
import { broadcastSelectedSourceChange, getDesktopSources } from "./sources";

/** The same source the screen list offers for this display. */
async function createScreenSource(displayId: number): Promise<SelectedSource | null> {
	const displays = getScreen().getAllDisplays();
	const index = displays.findIndex((display) => display.id === displayId);
	if (index < 0) return null;
	const sources = await getDesktopSources(
		{
			types: ["screen"],
			thumbnailSize: { width: 0, height: 0 },
		},
		{ strict: true },
	);
	const matched =
		sources.find((source) => source.display_id === String(displayId)) ??
		(sources.length === displays.length ? sources[index] : undefined);
	const isPrimary = getScreen().getPrimaryDisplay().id === displayId;
	return {
		id: getScreenSourceIdForDisplay({
			displayId: String(displayId),
			platform: process.platform,
			matchedSourceId: matched?.id,
		}),
		name: isPrimary ? `Screen ${index + 1} (Primary)` : `Screen ${index + 1}`,
		display_id: String(displayId),
		sourceType: "screen",
	};
}

/** The portal picks the screen itself; an area only rides along as a crop. */
function createPortalSource(pick: CapturePick | null): SelectedSource {
	const source: SelectedSource = {
		id: LINUX_PORTAL_SCREEN_SOURCE_ID,
		name: "System picker",
		sourceType: "screen",
	};
	if (pick?.kind !== "area") return source;
	const display = getScreen()
		.getAllDisplays()
		.find((entry) => entry.id === pick.displayId);
	if (!display) return source;
	const cropRegion = createCropRegionForArea(pick, display.bounds);
	if (!cropRegion) return source;
	return {
		...source,
		name: `Area ${pick.width}\u00d7${pick.height}`,
		display_id: String(display.id),
		area: { x: pick.x, y: pick.y, width: pick.width, height: pick.height },
		cropRegion,
	};
}

/**
 * The capture picker covers every display: hovering highlights the window under
 * the cursor, clicking immediately selects that window or screen, and dragging
 * creates an adjustable recording area.
 */
export function registerCapturePickerHandlers({
	pickSourceList,
}: {
	pickSourceList: () => Promise<SourceListPickResult>;
}) {
	let resolvePendingPick: ((pick: CapturePick | null) => void) | null = null;
	let pickableWindows: Promise<CapturePickerWindow[]> = Promise.resolve([]);

	const finishPick = (pick: CapturePick | null) => {
		const resolve = resolvePendingPick;
		resolvePendingPick = null;
		resolve?.(pick);
	};

	let activePick: Promise<unknown> | null = null;
	let resizing = false;
	let resizeDone: Promise<void> = Promise.resolve();
	const pickTarget = async () => {
		if (isCursorCaptureActive) return { success: false, canceled: true };
		if (process.platform === "linux" && isLikelyLinuxWaylandSession(process.env)) {
			// The portal owns which screen is captured and offers no region, so the
			// overlay here only collects an area: the recording keeps the screen and
			// the editor opens cropped to what was drawn. Windows it cannot identify.
			finishPick(null);
			pickableWindows = Promise.resolve([]);
			if (isCursorCaptureActive) return { success: false, canceled: true };
			const pick = await new Promise<CapturePick | null>((resolve) => {
				resolvePendingPick = resolve;
				createCapturePickerWindows(() => finishPick(null));
			});
			closeCapturePickerWindows();
			if (isCursorCaptureActive) return { success: false, canceled: true };
			if (!pick) return { success: false, canceled: true };
			const source = createPortalSource(pick);
			setSelectedSource(source);
			broadcastSelectedSourceChange();
			return {
				success: true,
				source,
				message: nativeT(source.cropRegion ? "portalAreaHint" : "portalPickerHint"),
			};
		}

		if (process.platform === "linux") return pickSourceList();

		finishPick(null);
		// List windows before the overlays cover them.
		pickableWindows = Promise.resolve(await listCapturePickerWindows());
		if (isCursorCaptureActive) return { success: false, canceled: true };
		const pick = await new Promise<CapturePick | null>((resolve) => {
			resolvePendingPick = resolve;
			// Closing an overlay without confirming cancels the pick.
			createCapturePickerWindows(() => finishPick(null));
		});
		closeCapturePickerWindows();
		if (!pick || isCursorCaptureActive) {
			return { success: false, canceled: true };
		}

		let source: SelectedSource | null;
		if (pick.kind === "area") {
			source = createAreaSource(pick);
		} else if (pick.kind === "window") {
			const window = (await pickableWindows).find((entry) => entry.id === pick.windowId);
			source = window ? createWindowSource(window) : null;
		} else {
			source = await createScreenSource(pick.displayId);
		}
		if (source) source = await validateCaptureSource(source);
		if (!source) {
			return { success: false, message: "That window or screen is no longer available." };
		}

		if (isCursorCaptureActive) return { success: false, canceled: true };
		// Recording brings the selected window forward; selection need not wait for it.
		setSelectedSource(source);
		broadcastSelectedSourceChange();
		stopWindowBoundsCapture();
		return { success: true, source };
	};
	ipcMain.handle("pick-capture-target", () => {
		if (isCursorCaptureActive) return { success: false, canceled: true };
		if (!activePick) {
			activePick = pickTarget()
				.catch((error) => {
					finishPick(null);
					closeCapturePickerWindows();
					return {
						success: false,
						message:
							error instanceof Error
								? error.message
								: "Unable to open the source picker.",
					};
				})
				.finally(() => {
					activePick = null;
				});
		}
		return activePick;
	});

	ipcMain.handle("resize-capture-window", async (event, input: unknown) => {
		if (
			!isCapturePickerWebContents(event.sender) ||
			!resolvePendingPick ||
			isCursorCaptureActive
		)
			return { success: false, error: "Open the source picker before resizing a window." };
		if (resizing) return { success: false, error: "A window resize is already in progress." };
		if (!input || typeof input !== "object" || Array.isArray(input))
			return { success: false, error: "Invalid window size." };
		const { windowId, width, height } = input as Record<string, unknown>;
		if (
			typeof windowId !== "string" ||
			![width, height].every(
				(n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 100 && n <= 16384,
			)
		)
			return { success: false, error: "Enter whole sizes from 100 to 16,384." };
		const session = resolvePendingPick;
		resizing = true;
		let finishResize!: () => void;
		resizeDone = new Promise<void>((resolve) => {
			finishResize = resolve;
		});
		try {
			const offered = (await pickableWindows).find((window) => window.id === windowId);
			if (!offered) throw new Error("That window is no longer available.");
			const fresh = (await listCapturePickerWindows()).find(
				(window) => window.id === windowId,
			);
			if (!fresh) throw new Error("That window is no longer available.");
			if (session !== resolvePendingPick || isCursorCaptureActive)
				throw new Error("Window selection was canceled.");
			const bounds = await resizeCaptureWindow(fresh, {
				width: width as number,
				height: height as number,
			});
			if (session !== resolvePendingPick || isCursorCaptureActive)
				throw new Error("Window selection was canceled.");
			const window = { ...fresh, ...bounds };
			pickableWindows = Promise.resolve(
				(await pickableWindows).map((entry) => (entry.id === window.id ? window : entry)),
			);
			for (const overlay of getCapturePickerWindows()) {
				if (!overlay.isDestroyed())
					overlay.webContents.send("capture-picker-window-resized", window);
			}
			return { success: true, window };
		} catch (error) {
			return {
				success: false,
				error: error instanceof Error ? error.message : "Could not resize this window.",
			};
		} finally {
			resizing = false;
			finishResize();
		}
	});

	ipcMain.handle("complete-capture-pick", async (event, input: unknown) => {
		if (!isCapturePickerWebContents(event.sender)) return;
		if (input && resizing) {
			const session = resolvePendingPick;
			await resizeDone;
			if (session !== resolvePendingPick) return;
		}
		if (
			input &&
			typeof input === "object" &&
			(input as { kind?: unknown }).kind === "area" &&
			!supportsAreaCapture() &&
			!supportsPortalAreaCrop()
		)
			return;
		if (!input || isCursorCaptureActive) {
			finishPick(null);
			return;
		}
		const displays = getScreen()
			.getAllDisplays()
			.map((display) => ({ id: display.id, bounds: display.bounds }));
		finishPick(
			normalizeCapturePick(
				input && typeof input === "object" ? { ...input, record: false } : input,
				displays,
				await pickableWindows,
			),
		);
	});

	ipcMain.handle("get-capture-picker-context", async (event, displayId: unknown) => {
		if (!isCapturePickerWebContents(event.sender)) throw new Error("Unknown picker window.");
		const display = getScreen()
			.getAllDisplays()
			.find((entry) => entry.id === Number(displayId));
		if (!display) {
			return {
				displayBounds: null,
				lastArea: null,
				allowArea: supportsAreaCapture() || supportsPortalAreaCrop(),
				windows: [],
				cursor: null,
			};
		}
		// Preserve global stacking order so a window expanding onto another display
		// can be inserted at its original rank by that display's overlay.
		const windows = await pickableWindows;
		return {
			displayBounds: display.bounds,
			allowArea: supportsAreaCapture() || supportsPortalAreaCrop(),
			lastArea: null,
			windows,
			cursor: getScreen().getCursorScreenPoint(),
		};
	});
}
