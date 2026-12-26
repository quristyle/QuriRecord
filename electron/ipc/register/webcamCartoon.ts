import { BrowserWindow, ipcMain } from "electron";
import {
	deleteWebcamCartoonModel,
	downloadWebcamCartoonModel,
	getWebcamCartoonModelStatus,
	sendWebcamCartoonModelProgress,
	WEBCAM_CARTOON_MODEL,
} from "../webcam/cartoonModel";
import {
	disposeWebcamCartoonSession,
	prepareWebcamCartoonSession,
	runWebcamCartoonFrame,
	type WebcamCartoonFrame,
} from "../webcam/cartoonSession";

/** What the settings panel shows before anything is downloaded. */
const MODEL_NOTICE = {
	id: WEBCAM_CARTOON_MODEL.id,
	title: WEBCAM_CARTOON_MODEL.title,
	author: WEBCAM_CARTOON_MODEL.author,
	license: WEBCAM_CARTOON_MODEL.license,
	licenseUrl: WEBCAM_CARTOON_MODEL.licenseUrl,
	projectUrl: WEBCAM_CARTOON_MODEL.projectUrl,
	sizeBytes: WEBCAM_CARTOON_MODEL.size,
} as const;

function isCartoonFrame(value: unknown): value is WebcamCartoonFrame {
	if (!value || typeof value !== "object") return false;
	const frame = value as Record<string, unknown>;
	return (
		typeof frame.width === "number" &&
		typeof frame.height === "number" &&
		(frame.pixels instanceof Uint8Array || frame.pixels instanceof Uint8ClampedArray)
	);
}

export function registerWebcamCartoonHandlers(): void {
	ipcMain.handle("get-webcam-cartoon-model", async () => {
		try {
			return { ...(await getWebcamCartoonModelStatus()), model: MODEL_NOTICE };
		} catch (error) {
			return {
				success: false,
				exists: false,
				path: null,
				model: MODEL_NOTICE,
				error: String(error),
			};
		}
	});

	ipcMain.handle("download-webcam-cartoon-model", async (event) => {
		try {
			return { success: true, path: await downloadWebcamCartoonModel(event.sender) };
		} catch (error) {
			return { success: false, error: String(error) };
		}
	});

	ipcMain.handle("delete-webcam-cartoon-model", async () => {
		try {
			// The session holds the weights open; it has to go before the file does.
			await disposeWebcamCartoonSession();
			await deleteWebcamCartoonModel();
			for (const window of BrowserWindow.getAllWindows()) {
				sendWebcamCartoonModelProgress(window.webContents, {
					status: "idle",
					progress: 0,
					path: null,
				});
			}
			return { success: true };
		} catch (error) {
			return { success: false, error: String(error) };
		}
	});

	ipcMain.handle("prepare-webcam-cartoon-session", async () => {
		try {
			return { success: true, ...(await prepareWebcamCartoonSession()) };
		} catch (error) {
			return { success: false, error: String(error) };
		}
	});

	ipcMain.handle("run-webcam-cartoon-frame", async (_event, frame: unknown) => {
		try {
			if (!isCartoonFrame(frame)) throw new Error("Invalid cartoon frame request.");
			const pixels = await runWebcamCartoonFrame({
				width: frame.width,
				height: frame.height,
				pixels: new Uint8Array(
					frame.pixels.buffer,
					frame.pixels.byteOffset,
					frame.pixels.byteLength,
				),
			});
			return { success: true, pixels };
		} catch (error) {
			return { success: false, error: String(error) };
		}
	});
}
