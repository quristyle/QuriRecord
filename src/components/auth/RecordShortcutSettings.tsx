import { Button } from "@heroui/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/ui/toast";
import { SettingsRow } from "@/components/video-editor/SettingsRow";
import { useI18n } from "@/contexts/I18nContext";
import { acceleratorFromKeyEvent, formatRecordShortcut } from "@/shared/recordShortcut";

type RecordShortcutState = Awaited<ReturnType<Window["electronAPI"]["getRecordShortcut"]>>;
type RecordShortcutApi = Pick<
	Window["electronAPI"],
	"getRecordShortcut" | "setRecordShortcut" | "suspendRecordShortcut"
>;

function recordShortcutApi(): RecordShortcutApi | null {
	const api = (globalThis as typeof globalThis & { electronAPI?: Partial<Window["electronAPI"]> })
		.electronAPI;
	return api &&
		typeof api.getRecordShortcut === "function" &&
		typeof api.setRecordShortcut === "function" &&
		typeof api.suspendRecordShortcut === "function"
		? (api as RecordShortcutApi)
		: null;
}

/** The system-wide shortcut that presses the recording panel's record button. */
export function RecordShortcutSettings() {
	const { t } = useI18n();
	const [state, setState] = useState<RecordShortcutState | null>(null);
	const [capturing, setCapturing] = useState(false);
	const [busy, setBusy] = useState(false);
	const mounted = useRef(true);

	useEffect(() => {
		mounted.current = true;
		void recordShortcutApi()
			?.getRecordShortcut()
			.then((next) => {
				if (mounted.current) setState(next);
			});
		return () => {
			mounted.current = false;
		};
	}, []);

	const save = useCallback(
		async (accelerator: string) => {
			const api = recordShortcutApi();
			if (!api) return;
			setBusy(true);
			try {
				const next = await api.setRecordShortcut(accelerator);
				if (!mounted.current) return;
				setState(next);
				if (next.rejected) {
					toast.error(
						t(
							"settings.recordShortcut.taken",
							"{{shortcut}} is already used by another app. Choose a different combination.",
							{ shortcut: formatRecordShortcut(next.rejected, next.platform) },
						),
					);
				} else {
					toast.success(t("settings.recordShortcut.saved", "Record shortcut saved."));
				}
			} finally {
				if (mounted.current) setBusy(false);
			}
		},
		[t],
	);

	useEffect(() => {
		if (!capturing) return;
		const api = recordShortcutApi();
		void api?.suspendRecordShortcut(true);
		const handleKey = (event: KeyboardEvent) => {
			event.preventDefault();
			event.stopPropagation();
			if (event.key === "Escape") {
				setCapturing(false);
				return;
			}
			const accelerator = acceleratorFromKeyEvent(event);
			// Only modifiers so far, or a key a global shortcut cannot use.
			if (!accelerator) return;
			setCapturing(false);
			void save(accelerator);
		};
		window.addEventListener("keydown", handleKey, { capture: true });
		return () => {
			window.removeEventListener("keydown", handleKey, { capture: true });
			// Saving re-registers on its own; this restores the old one after Esc.
			void api?.suspendRecordShortcut(false);
		};
	}, [capturing, save]);

	if (!recordShortcutApi()) return null;

	const platform = state?.platform ?? "";
	const accelerator = state?.accelerator ?? "";
	const label = accelerator
		? formatRecordShortcut(accelerator, platform)
		: t("settings.recordShortcut.off", "Off");
	const description =
		accelerator && state && !state.registered
			? t(
					"settings.recordShortcut.unavailable",
					"This shortcut could not be registered. Another app may be using it.",
				)
			: t(
					"settings.recordShortcut.description",
					"Press anywhere to start recording, as if you pressed Record on the recording panel - even while QuriRecord is in the tray. Press again to stop.",
				);

	return (
		<div className="settings-group settings-shortcuts-group">
			<SettingsRow
				title={t("settings.recordShortcut.title", "Start recording (global)")}
				description={description}
				descriptionInline
			>
				<div className="flex flex-wrap items-center gap-2">
					<Button
						variant="secondary"
						size="sm"
						isDisabled={busy || !state}
						onPress={() => setCapturing((value) => !value)}
						aria-label={
							capturing
								? t("settings.recordShortcut.press", "Press the new shortcut…")
								: t(
										"settings.recordShortcut.change",
										"Change shortcut, currently {{shortcut}}",
										{
											shortcut: label,
										},
									)
						}
						className={`min-w-[120px] select-none text-xs${capturing ? " motion-safe:animate-pulse" : ""}`}
					>
						{capturing
							? t("settings.recordShortcut.press", "Press the new shortcut…")
							: label}
					</Button>
					{state && accelerator !== state.defaultAccelerator && (
						<Button
							variant="ghost"
							size="sm"
							isDisabled={busy}
							onPress={() => {
								setCapturing(false);
								void save(state.defaultAccelerator);
							}}
						>
							{t("settings.recordShortcut.reset", "Default")}
						</Button>
					)}
					{accelerator && (
						<Button
							variant="ghost"
							size="sm"
							isDisabled={busy}
							onPress={() => {
								setCapturing(false);
								void save("");
							}}
						>
							{t("settings.recordShortcut.disable", "Turn off")}
						</Button>
					)}
				</div>
			</SettingsRow>
		</div>
	);
}
