import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Toaster, toast } from "@/components/ui/toast";
import { useI18n } from "@/contexts/I18nContext";
import { ShortcutsProvider } from "@/contexts/ShortcutsContext";
import { beginAppOperation, setDiagnosticView } from "@/lib/feedback/diagnostics";
import type { ProjectLibraryEntry } from "../ProjectBrowserDialog";
import {
	errorSourceName,
	isMissingProjectRecording,
	projectLoadError,
} from "../project/projectLoadError";
import type { PreparedProject } from "../project/useInitialEditorSource";
import { useProjectLibraryReader } from "../project/useProjectLibraryReader";
import { fromFileUrl } from "../projectMediaPaths";
import { Dashboard } from "./Dashboard";
import { DashboardSettingsContext } from "./DashboardSettings";
import { readStartupProjectLibrary } from "./startupProjectLibrary";
import { ThumbnailMediaWork } from "./thumbnailWork";
import type { ProjectOpenPresentation } from "./types";

const HomeSettingsContent = lazy(() => import("./HomeSettingsContent"));

type Props = {
	onEnterEditor: (
		project?: PreparedProject,
		sharePath?: string,
		importedMediaPath?: string,
		animate?: () => void,
	) => Promise<void> | void;
};

export default function HomeWindow(props: Props) {
	return (
		<ShortcutsProvider>
			<HomeProjects {...props} />
		</ShortcutsProvider>
	);
}

function HomeProjects({ onEnterEditor }: Props) {
	const { t } = useI18n();
	const [projectLibraryEntries, setProjectLibraryEntries] = useState<ProjectLibraryEntry[]>([]);
	const [projectLibraryLoading, setProjectLibraryLoading] = useState(true);
	const [projectLibraryError, setProjectLibraryError] = useState<string | null>(null);
	const [thumbnailWork, setThumbnailWork] = useState(false);
	useEffect(() => {
		if (projectLibraryLoading) return;
		// Commit the usable project grid before letting missing images start
		// rendering a composition, which may import Pixi and decode a frame.
		let inner: number | undefined;
		const outer = requestAnimationFrame(() => {
			inner = requestAnimationFrame(() => setThumbnailWork(true));
		});
		return () => {
			cancelAnimationFrame(outer);
			if (inner !== undefined) cancelAnimationFrame(inner);
		};
	}, [projectLibraryLoading]);
	const refreshLibrary = useProjectLibraryReader({
		setProjectLibraryEntries,
		setProjectLibraryLoading,
		setProjectLibraryError,
	});
	const initialRead = useRef(false);
	const actionPending = useRef(false);
	const [dashboardSection, setDashboardSection] = useState<"projects" | "settings">("projects");
	useEffect(() => {
		// The tray can ask for Settings before this window exists, so pull the
		// parked request on mount as well as listening for a later one.
		void window.electronAPI?.consumeDashboardRequest?.().then(
			(section) => {
				if (section) setDashboardSection(section);
			},
			() => undefined,
		);
		return window.electronAPI?.onOpenDashboardSection?.(setDashboardSection);
	}, []);
	const [trafficLightsVisible, setTrafficLightsVisible] = useState(
		() => document.documentElement.dataset.nativeTrafficLights === "true",
	);
	useEffect(() => {
		const sync = (chrome: { trafficLightsVisible: boolean }) =>
			setTrafficLightsVisible(chrome.trafficLightsVisible);
		void window.electronAPI.getWindowChrome?.().then(sync, () => undefined);
		return window.electronAPI.onWindowChromeChanged?.(sync);
	}, []);
	useEffect(() => {
		if (initialRead.current) return;
		initialRead.current = true;
		// In this confirmed empty window the dashboard owns the HUD request, not the editor.
		localStorage.removeItem("qurirecord.open-dashboard");
		setDiagnosticView("home");
		const operation = beginAppOperation("home.open");
		operation.step("empty-session");
		void refreshLibrary(operation.id, readStartupProjectLibrary).finally(() =>
			operation.finish("succeeded"),
		);
	}, [refreshLibrary]);
	useEffect(() => {
		// Keep a restored Home window on Home when the HUD hands focus back.
		const consumeHomeRequest = () => {
			if (localStorage.getItem("qurirecord.open-dashboard"))
				localStorage.removeItem("qurirecord.open-dashboard");
		};
		window.addEventListener("storage", consumeHomeRequest);
		return () => window.removeEventListener("storage", consumeHomeRequest);
	}, []);
	const reportOpenError = (error: unknown, path?: string) => {
		const { title, description } = projectLoadError(error);
		toast.error(path ? `${title}: ${errorSourceName(path)}` : title, {
			id: "project-open-error",
			description,
			action:
				path && isMissingProjectRecording(error)
					? {
							label: t("notifications.locateRecording", "Locate recording"),
							onClick: () =>
								void runOpen(
									() => window.electronAPI.relinkProjectRecording(path),
									path,
								),
						}
					: undefined,
		});
	};
	const runOpen = async (
		read: () => Promise<Awaited<ReturnType<Window["electronAPI"]["openVideoFilePicker"]>>>,
		fallbackPath?: string,
		share = false,
		presentation?: ProjectOpenPresentation,
	) => {
		if (actionPending.current) return;
		actionPending.current = true;
		try {
			presentation?.showLoading();
			const result = await read();
			if (result.canceled) return;
			const path = result.path ?? fallbackPath;
			if (!result.success) {
				reportOpenError(result.error || result.message || "Failed to load project", path);
				return;
			}
			if (result.project) {
				toast.dismiss("project-open-error");
				await onEnterEditor(
					{ project: result.project, path, recovered: result.recovered },
					share ? path : undefined,
					undefined,
					presentation?.animate,
				);
				return;
			}
			if (!path || fallbackPath) {
				reportOpenError("Invalid project file format", path);
				return;
			}
			const setPath = await window.electronAPI.setCurrentVideoPath(fromFileUrl(path), {
				preserveProjectPath: false,
			});
			if (!setPath.success) throw new Error("Could not load media");
			toast.dismiss("project-open-error");
			toast.success(t("notifications.mediaImported", "Media imported"));
			onEnterEditor(undefined, undefined, fromFileUrl(path));
		} catch (error) {
			reportOpenError(error, fallbackPath);
		} finally {
			actionPending.current = false;
		}
	};
	const importFile = () =>
		runOpen(() => window.electronAPI.openVideoFilePicker({ includeProjects: true }));
	const importFileRef = useRef(importFile);
	importFileRef.current = importFile;
	useEffect(() => window.electronAPI.onMenuLoadProject?.(() => void importFileRef.current()), []);
	return (
		<>
			<DashboardSettingsContext.Provider
				value={
					<Suspense fallback={null}>
						<HomeSettingsContent
						/>
					</Suspense>
				}
			>
				<ThumbnailMediaWork.Provider value={thumbnailWork}>
					<Dashboard
						open
						initialSection={dashboardSection}
						onOpenChange={() => {
							/* An empty standalone window has no editor underneath. */
						}}
						entries={projectLibraryEntries}
						loading={projectLibraryLoading}
						libraryError={projectLibraryError}
						onRetryLibraryLoad={refreshLibrary}
						error={null}
						headerLeftControlsPaddingClass={trafficLightsVisible ? "pl-[76px]" : ""}
						onImportFile={importFile}
						onOpenProject={(path, presentation) =>
							runOpen(
								() => window.electronAPI.openProjectFileAtPath(path),
								path,
								false,
								presentation,
							)
						}
						onRenameProject={async (path, name) => {
							const result = await window.electronAPI.renameLibraryProject(
								path,
								name,
							);
							if (!result.success || !result.path)
								throw new Error(result.error || "Could not rename project");
							await refreshLibrary();
							return result.path;
						}}
						onDeleteProjects={async (paths, options) => {
							const result = await window.electronAPI.trashProjectFiles(
								paths,
								options,
							);
							await refreshLibrary();
							if (result.errors.length)
								toast.error(
									t(
										"notifications.deleteProjectsFailed",
										"Could not delete some projects",
									),
									{
										description: result.errors.join("\n"),
									},
								);
							if (result.sourcesKept?.length)
								toast.info(
									t(
										"ui.cleanup.sharedSourcesKept",
										"Source files kept: {{count}}.",
										{
											count: result.sourcesKept.length,
										},
									),
								);
							return result.deleted;
						}}
					/>
				</ThumbnailMediaWork.Provider>
			</DashboardSettingsContext.Provider>
			<Toaster className="pointer-events-auto" />
		</>
	);
}
