import { Button, Switch } from "@heroui/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { SettingsRow } from "@/components/video-editor/SettingsRow";
import { useI18n } from "@/contexts/I18nContext";

type UpdateState = Awaited<ReturnType<Window["electronAPI"]["getUpdateState"]>>;

const DOWNLOADS_PAGE_URL = "https://jsini.co.kr/ko/downloads";

type UpdateApi = Window["electronAPI"];

function updateApi(): UpdateApi | null {
	const api = (globalThis as typeof globalThis & { electronAPI?: Partial<UpdateApi> })
		.electronAPI;
	return api && typeof api.getUpdateState === "function" ? (api as UpdateApi) : null;
}

/** Updates: what version this is, whether it renews itself, and where to get one by hand. */
export function UpdateSettings() {
	const { t } = useI18n();
	const [state, setState] = useState<UpdateState | null>(null);
	const [busy, setBusy] = useState(false);
	const mounted = useRef(true);

	const run = useCallback(async (action: (api: UpdateApi) => Promise<UpdateState>) => {
		const api = updateApi();
		if (!api) return;
		setBusy(true);
		try {
			const next = await action(api);
			if (mounted.current && next) setState(next);
		} finally {
			if (mounted.current) setBusy(false);
		}
	}, []);

	useEffect(() => {
		mounted.current = true;
		const api = updateApi();
		if (!api) return () => undefined;
		void api.getUpdateState().then((next) => {
			if (mounted.current) setState(next);
		});
		// The check runs in the main process, so progress arrives on its own.
		const stop = api.onUpdateState?.((next) => {
			if (mounted.current) setState(next);
		});
		return () => {
			mounted.current = false;
			stop?.();
		};
	}, []);

	const status = state?.status ?? "idle";
	const version = state?.version ?? "";
	const statusText =
		status === "checking"
			? t("settings.update.checking", "Checking…")
			: status === "latest"
				? t("settings.update.latest", "QuriRecord is up to date.")
				: status === "available"
					? t("settings.update.available", "Version {{version}} is available.", {
							version,
						})
					: status === "downloading"
						? t("settings.update.downloading", "Downloading… {{percent}}%", {
								percent: state?.percent ?? 0,
							})
						: status === "ready"
							? t(
									"settings.update.ready",
									"Version {{version}} is ready. Restart to install it.",
									{ version },
								)
							: status === "error"
								? t("settings.update.failed", "Could not check for updates.")
								: "";

	return (
		<div className="update-preferences space-y-3">
			<header className="dashboard-settings-group dashboard-settings-subgroup">
				<h2>{t("settings.update.title", "Updates")}</h2>
			</header>
			<div className="settings-group">
				{state?.supported && (
					<Switch
						aria-label={t("settings.update.automatic", "Automatic updates")}
						isSelected={state.automatic}
						isDisabled={busy}
						onChange={(automatic) =>
							void run((api) => api.setAutomaticUpdates(automatic))
						}
						className="application-preference-switch"
					>
						<SettingsRow
							title={t("settings.update.automatic", "Automatic updates")}
							description={t(
								"settings.update.automaticDescription",
								"Find new versions, download them, and install when QuriRecord closes.",
							)}
							descriptionInline
						>
							<Switch.Content>
								<Switch.Control>
									<Switch.Thumb />
								</Switch.Control>
							</Switch.Content>
						</SettingsRow>
					</Switch>
				)}
				<SettingsRow
					title={t("settings.update.currentVersion", "Current version {{version}}", {
						version: state?.currentVersion ?? "",
					})}
					description={
						statusText ||
						(state && !state.supported
							? t(
									"settings.update.unsupported",
									"This build cannot update itself. Get the new version from the downloads page.",
								)
							: undefined)
					}
					descriptionInline
				>
					<div className="flex items-center gap-2">
						{status === "available" && (
							<Button
								variant="secondary"
								size="sm"
								isDisabled={busy}
								onPress={() => void run((api) => api.downloadUpdate())}
							>
								{t("settings.update.download", "Download")}
							</Button>
						)}
						{status === "ready" && (
							<Button
								size="sm"
								isDisabled={busy}
								onPress={() => void run((api) => api.installUpdate())}
							>
								{t("settings.update.install", "Restart and install")}
							</Button>
						)}
						{state?.supported && (
							<Button
								variant="secondary"
								size="sm"
								isDisabled={busy || status === "checking"}
								onPress={() => void run((api) => api.checkForUpdates())}
							>
								{t("settings.update.check", "Check now")}
							</Button>
						)}
					</div>
				</SettingsRow>
				<SettingsRow title={t("settings.update.downloads", "Open the downloads page")}>
					<a
						className="text-sm underline"
						href={state?.downloadsUrl ?? DOWNLOADS_PAGE_URL}
						target="_blank"
						rel="noreferrer"
					>
						jsini.co.kr
					</a>
				</SettingsRow>
			</div>
		</div>
	);
}
