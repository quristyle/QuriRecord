import { Button } from "@heroui/react";
import { PauseIcon, PlayIcon, Trash } from "@/components/ui/icons";
import { SlidingHighlight } from "@/components/ui/sliding-highlight";
import { useScopedT } from "@/contexts/I18nContext";
import styles from "./LaunchWindow.module.css";

interface RecordingControlsProps {
	paused: boolean;
	busy?: boolean;
	elapsed: number;
	onPauseResume: () => void;
	onStopRecording: () => void;
	onCancelRecording: () => void | Promise<unknown>;
	formatTime: (seconds: number) => string;
}

export function RecordingControls({
	paused,
	busy = false,
	elapsed,
	onPauseResume,
	onStopRecording,
	onCancelRecording,
	formatTime,
}: RecordingControlsProps) {
	const t = useScopedT("launch");
	const captureT = useScopedT("capture");
	return (
		<div
			role="group"
			aria-label={captureT("recordingControls")}
			className={`${styles.captureControls} sliding-highlight-group`}
		>
			<SlidingHighlight items=".button--ghost" />
			<Button
				isIconOnly
				variant="ghost"
				isDisabled={busy}
				className={styles.hudAction}
				aria-label={t("recording.stop")}
				onPress={onStopRecording}
			>
				<span aria-hidden="true" className={styles.stopSquare} />
			</Button>
			<div className={styles.recordingTimer}>
				<span role="timer" aria-live="off" className="text-sm font-semibold tabular-nums">
					{formatTime(elapsed).replace(/^0(?=\d:)/, "")}
				</span>
			</div>
			<span aria-hidden="true" className={styles.captureDivider} />
			<Button
				isIconOnly
				variant="ghost"
				isDisabled={busy}
				className={styles.hudAction}
				onPress={onPauseResume}
				aria-label={paused ? t("recording.resume") : t("recording.pause")}
			>
				{paused ? (
					<PlayIcon className="size-[18px]" />
				) : (
					<PauseIcon className="size-[18px]" />
				)}
			</Button>
			<Button
				isIconOnly
				variant="ghost"
				isDisabled={busy}
				className={styles.hudAction}
				aria-label={captureT("discardRecording")}
				onPress={onCancelRecording}
			>
				<Trash className="size-[18px]" />
			</Button>
		</div>
	);
}
