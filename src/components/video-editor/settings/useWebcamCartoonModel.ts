import { useCallback, useEffect, useState } from "react";
import type {
	WebcamCartoonModelNotice,
	WebcamCartoonModelProgress,
} from "@/shared/webcamCartoonModel";

export interface WebcamCartoonModelState {
	/** Null until the main process answers, and in a browser build that has none. */
	notice: WebcamCartoonModelNotice | null;
	supported: boolean;
	exists: boolean;
	downloading: boolean;
	progress: number;
	/** Why the mode cannot draw right now, in the author's or the runtime's words. */
	error: string | null;
	download: () => void;
	remove: () => void;
}

/**
 * The weights are never shipped, so the panel has to say what is missing and let
 * the download be asked for. `selected` also warms the session, which is the only
 * way to learn that a present model still cannot run on this machine.
 */
export function useWebcamCartoonModel(selected: boolean): WebcamCartoonModelState {
	const [notice, setNotice] = useState<WebcamCartoonModelNotice | null>(null);
	const [supported, setSupported] = useState(false);
	const [exists, setExists] = useState(false);
	const [progress, setProgress] = useState<WebcamCartoonModelProgress>({
		status: "idle",
		progress: 0,
	});
	const [error, setError] = useState<string | null>(null);

	const refresh = useCallback(async () => {
		const api = window.electronAPI;
		if (!api?.getWebcamCartoonModel) {
			setSupported(false);
			return;
		}
		setSupported(true);
		const state = await api.getWebcamCartoonModel();
		setNotice(state.model ?? null);
		setExists(state.exists);
		if (!state.exists) setError(null);
	}, []);

	useEffect(() => {
		void refresh();
		const unsubscribe = window.electronAPI?.onWebcamCartoonModelDownloadProgress?.(
			(payload) => {
				setProgress(payload);
				if (payload.status === "downloaded") {
					setExists(true);
					setError(null);
				}
				if (payload.status === "error") setError(payload.error ?? null);
			},
		);
		return unsubscribe;
	}, [refresh]);

	useEffect(() => {
		if (!selected || !exists) return;
		let cancelled = false;
		void window.electronAPI?.prepareWebcamCartoonSession?.().then((result) => {
			if (cancelled) return;
			setError(result.success ? null : (result.error ?? "The cartoon model could not load."));
		});
		return () => {
			cancelled = true;
		};
	}, [selected, exists]);

	const download = useCallback(() => {
		setError(null);
		setProgress({ status: "downloading", progress: 0 });
		void window.electronAPI?.downloadWebcamCartoonModel?.().then((result) => {
			if (!result.success) setError(result.error ?? "The download failed.");
			void refresh();
		});
	}, [refresh]);

	const remove = useCallback(() => {
		void window.electronAPI?.deleteWebcamCartoonModel?.().then((result) => {
			if (!result.success) setError(result.error ?? "The model could not be deleted.");
			setProgress({ status: "idle", progress: 0 });
			void refresh();
		});
	}, [refresh]);

	return {
		notice,
		supported,
		exists,
		downloading: progress.status === "downloading",
		progress: progress.progress,
		error,
		download,
		remove,
	};
}
