import { type ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { LoadingTransition } from "@/components/ui/loading-transition";
import { Toaster } from "@/components/ui/toast";
import type { useI18n } from "@/contexts/I18nContext";
import { getStartupView } from "@/lib/startupView";
import { RECORDING_DRAG_TYPE } from "@/types/recordingLibrary";
import { DashboardSettingsContext } from "../dashboard/DashboardSettings";
import { HomeLoadingSkeleton } from "../dashboard/HomeLoadingSkeleton";
import { collectLibrarySourceProtection } from "../dashboard/librarySourceProtection";
import type { ProjectOpenPresentation } from "../dashboard/types";
import type { useEditorExportController } from "../export/useEditorExportController";
import type { useExportDimensions } from "../export/useExportDimensions";
import type { useExportSession } from "../export/useExportSession";
import type { useExportSettings } from "../export/useExportSettings";
import { useAutoApplyZooms } from "../hooks/useAutoApplyZooms";
import type { useTimelineEditingController } from "../hooks/useTimelineEditingController";
import { useVideoSourceRecovery } from "../hooks/useVideoSourceRecovery";
import { RecordingLibraryPanel } from "../library/RecordingLibraryPanel";
import type { useRecordingLibrary } from "../library/useRecordingLibrary";
import type { useVideoEditorPresets } from "../presets/useVideoEditorPresets";
import { isMissingProjectRecording } from "../project/projectLoadError";
import type { useEditorProjectController } from "../project/useEditorProjectController";
import { resolveVideoUrl } from "../projectPersistence";
import { SettingsPanel } from "../SettingsPanel";
import type { useAppearanceState } from "../state/useAppearanceState";
import type { useEditorUiState } from "../state/useEditorUiState";
import type { useProjectState } from "../state/useProjectState";
import type { useTimelineState } from "../state/useTimelineState";
import { AutoZoomNudgeContext, useAutoZoomNudge } from "../timeline/useAutoZoomNudge";
import type { EditorEffectSection } from "../types";
import { AppSettingsDialog } from "./AppSettingsDialog";
import { EditorDialogs } from "./EditorDialogs";
import { EditorHeader } from "./EditorHeader";
import { EditorLoadingSkeleton } from "./EditorLoadingSkeleton";
import { EditorPreviewPanel } from "./EditorPreviewPanel";
import { EditorSidebar } from "./EditorSidebar";
import { EditorTimelinePanel } from "./EditorTimelinePanel";
import { ProjectLoadError } from "./ProjectLoadError";
import { ProjectLoadingStatus } from "./ProjectLoadingStatus";

type Props = {
	launchingSavedProject: boolean;
	onProjectReady?: (error: string | null) => void;
	shareAfterOpen?: string;
	library: ReturnType<typeof useRecordingLibrary>;
	t: ReturnType<typeof useI18n>["t"];
	project: ReturnType<typeof useProjectState>;
	appearance: ReturnType<typeof useAppearanceState>;
	timeline: ReturnType<typeof useTimelineState>;
	ui: ReturnType<typeof useEditorUiState>;
	presets: ReturnType<typeof useVideoEditorPresets>;
	projectController: ReturnType<typeof useEditorProjectController>;
	editing: ReturnType<typeof useTimelineEditingController>;
	exportController: ReturnType<typeof useEditorExportController>;
	exportSettings: ReturnType<typeof useExportSettings>;
	exportSession: ReturnType<typeof useExportSession>;
	exportDimensions: ReturnType<typeof useExportDimensions>;
	settingsPanelProps: ComponentProps<typeof SettingsPanel>;
	headerLeftControlsPaddingClass: string;
	hasCaptionsForSidecar: boolean;
	nvidiaCudaExportAvailable: boolean;
	experimentalNvidiaCudaExport: boolean;
	setExperimentalNvidiaCudaExport: (enabled: boolean) => void;
	effectiveShowCursor: boolean;
	previewAspectRatioValue: number;
};

export function EditorShell(props: Props) {
	const addMenuTriggerRef = useRef<HTMLButtonElement>(null);
	const [timelineZoomPosition, setTimelineZoomPosition] = useState<number | null>(null);
	const [appSettingsOpen, setAppSettingsOpen] = useState(false);
	const [dashboardInitialSection, setDashboardInitialSection] = useState<"projects" | "settings">(
		"projects",
	);
	const {
		t,
		project,
		appearance,
		timeline,
		ui,
		presets,
		projectController,
		editing,
		exportController,
		exportSettings,
		exportSession,
		exportDimensions,
		settingsPanelProps,
		headerLeftControlsPaddingClass,
		hasCaptionsForSidecar,
		nvidiaCudaExportAvailable,
		experimentalNvidiaCudaExport,
		setExperimentalNvidiaCudaExport,
		effectiveShowCursor,
		previewAspectRatioValue,
	} = props;
	const [completeProjectOpen, setCompleteProjectOpen] = useState<
		((error: string | null) => void) | null
	>(null);
	const reportedLaunch = useRef(false);
	const { onProjectReady } = props;
	const { loading, error, setError, videoPath } = project;
	const waitingForProject = Boolean(
		(onProjectReady && !reportedLaunch.current) || completeProjectOpen,
	);
	const awaitingEditorFrame = Boolean(waitingForProject && videoPath && !error);
	const editorLoading = (loading && !error) || awaitingEditorFrame;
	useEffect(() => {
		if (!awaitingEditorFrame || loading) return;
		// Decoders can stall without raising a media error.
		const timeout = window.setTimeout(
			() => setError("Failed to load video: the preview did not become ready in time."),
			15_000,
		);
		return () => window.clearTimeout(timeout);
	}, [awaitingEditorFrame, loading, setError]);
	useEffect(() => {
		if (!waitingForProject || (loading && !error)) return;
		const finish = (openError: string | null) => {
			if (onProjectReady && !reportedLaunch.current) {
				reportedLaunch.current = true;
				onProjectReady(openError);
			}
			if (completeProjectOpen) {
				setCompleteProjectOpen(null);
				completeProjectOpen(openError);
			}
		};
		if (error || !videoPath) {
			finish(error || "Failed to load video: the project has no preview source.");
			return;
		}
		if (!ui.isPreviewReady || !Number.isFinite(ui.duration) || ui.duration <= 0) return;
		// Let the metadata-driven preview dimensions commit before revealing the editor.
		const frame = requestAnimationFrame(() => finish(null));
		return () => cancelAnimationFrame(frame);
	}, [
		completeProjectOpen,
		error,
		loading,
		onProjectReady,
		ui.duration,
		ui.isPreviewReady,
		videoPath,
		waitingForProject,
	]);
	const shouldNudgeAutoZooms = useAutoZoomNudge(
		projectController.snapshot.currentSourcePath,
		projectController.snapshot.currentPersistedEditorState,
		// A source replacement can retain the previous preview's ready flag for a
		// render. Wait for the new timeline before capturing its unedited baseline.
		!project.loading && ui.isPreviewReady && ui.duration > 0 && ui.clipInitializedRef.current,
	);
	useAutoApplyZooms({
		enabled: appearance.autoApplyFreshRecordingAutoZooms,
		setEnabled: appearance.setAutoApplyFreshRecordingAutoZooms,
		removeZooms: editing.zoomCommands.handleZoomDelete,
		sourcePath: project.videoSourcePath,
		ready: !project.loading && ui.isPreviewReady && ui.clipInitializedRef.current,
		isSavedProject: project.openedSavedProject,
		totalMs: ui.duration * 1000,
		clipRegions: timeline.clipRegions,
		zoomRegions: timeline.zoomRegions,
		cursorTelemetry: editing.cursor.normalizedCursorTelemetry,
		recordingZoomMarkers: editing.cursor.recordingZoomMarkers,
		cursorTelemetrySourcePath: timeline.cursorTelemetrySourcePath,
		motion: appearance,
		onZoomSuggested: editing.zoomCommands.handleZoomSuggested,
	});
	const openDashboard = (section: "projects" | "settings" = "projects") => {
		setDashboardInitialSection(section);
		void projectController.openActions.handleOpenProjectBrowser();
	};
	const openDashboardRef = useRef(openDashboard);
	openDashboardRef.current = openDashboard;
	useEffect(() => {
		// Tray Home/Settings have no renderer of their own: main parks the request
		// for a window that is still loading and sends it to one already open.
		const open = (section: "projects" | "settings") => openDashboardRef.current(section);
		void window.electronAPI?.consumeDashboardRequest?.().then(
			(section) => {
				if (section) open(section);
			},
			() => undefined,
		);
		return window.electronAPI?.onOpenDashboardSection?.(open);
	}, []);
	const library = props.library;
	// biome-ignore lint/correctness/useExhaustiveDependencies: Changing the active inspector closes the Videos view.
	useEffect(() => {
		library.setOpen(false);
	}, [ui.activeEffectSection, library.setOpen]);
	const timelinePanelRef = useRef<HTMLDivElement>(null);
	const selectInspectorSection = (section: EditorEffectSection) => {
		library.setOpen(false);
		timeline.setSelectedAnnotationId(null);
		timeline.setSelectedZoomId(null);
		timeline.setSelectedClipId(null);
		timeline.setSelectedAudioId(null);
		timeline.setSelectedCaptionId(null);
		ui.setActiveEffectSection(section);
	};
	const wasImporting = useRef(false);
	useEffect(() => {
		if (wasImporting.current && !library.importing) timelinePanelRef.current?.focus();
		wasImporting.current = library.importing;
	}, [library.importing]);
	const { setIsPreviewReady, setPreviewVersion } = ui;
	const remountRecoveredVideo = useCallback(() => {
		setIsPreviewReady(false);
		setPreviewVersion((version) => version + 1);
	}, [setIsPreviewReady, setPreviewVersion]);
	const { handlePreviewError, mediaFailureKind } = useVideoSourceRecovery(
		project,
		remountRecoveredVideo,
	);
	const [retryingSource, setRetryingSource] = useState(false);
	const [dismissedError, setDismissedError] = useState<{
		message: string;
		source: string | null;
	} | null>(null);
	const errorSource = project.currentProjectPath ?? project.videoSourcePath;
	useEffect(() => {
		if (!project.error) setDismissedError(null);
		else ui.setIsPlaying(false);
	}, [project.error, ui.setIsPlaying]);
	const showProjectError =
		project.error &&
		(dismissedError?.message !== project.error || dismissedError?.source !== errorSource);

	const latestProject = useRef(project);
	latestProject.current = project;
	const retrySource = async () => {
		if (retryingSource || !project.videoSourcePath) return;
		const source = project.videoSourcePath;
		const errorAtRetry = project.error;
		const isCurrent = () =>
			latestProject.current.videoSourcePath === source &&
			latestProject.current.error === errorAtRetry;
		setRetryingSource(true);
		try {
			const url = await resolveVideoUrl(source);
			if (!isCurrent()) return;
			project.setVideoPath(url);
			remountRecoveredVideo();
			project.setError(null);
		} catch (error) {
			if (isCurrent())
				project.setError(error instanceof Error ? error.message : String(error));
		} finally {
			setRetryingSource(false);
		}
	};
	const {
		snapshot,
		history,
		lifecycle,
		autoCaption,
		saveActions,
		openActions,
		hasUnsavedChanges,
	} = projectController;
	const missingRecordingProjectPath =
		project.error && isMissingProjectRecording(project.error)
			? project.currentProjectPath
			: null;
	const locateRecording = missingRecordingProjectPath
		? () => {
				if (retryingSource) return;
				setRetryingSource(true);
				void openActions
					.handleRelinkProjectRecording(missingRecordingProjectPath)
					.finally(() => setRetryingSource(false));
			}
		: undefined;
	const protectedSnapshotRef = useRef(lifecycle.currentProjectSnapshot);
	protectedSnapshotRef.current = lifecycle.currentProjectSnapshot;
	const getProtectedSourcePaths = useCallback(
		() => collectLibrarySourceProtection(protectedSnapshotRef.current),
		[],
	);

	const {
		cursor,
		projection,
		audio,
		playback,
		captionCommands,
		zoomCommands,
		clipCommands,
		audioCommands,
		annotationCommands,
		handleSelectAnnotation,
	} = editing;
	const { dialogActions, status: exportStatus } = exportController;
	const { timelineRef } = ui;
	const clearAllZooms = useCallback(() => timelineRef.current?.clearAllZooms(), [timelineRef]);
	const dashboardSettingsContent = useMemo(
		() => (
			<SettingsPanel
				{...settingsPanelProps}
				hideAppearance
				activeEffectSection="settings"
				selectedAnnotationId={null}
				selectedClipId={null}
				advanced
			/>
		),
		[settingsPanelProps],
	);
	const editorDialogs = (
		<DashboardSettingsContext.Provider value={dashboardSettingsContent}>
				<AppSettingsDialog
					open={appSettingsOpen}
					onOpenChange={setAppSettingsOpen}
					onImportFile={openActions.handleImportMediaOrProject}
				/>
				<EditorDialogs
					getProtectedSourcePaths={getProtectedSourcePaths}
					editorTitle={
						project.videoPath && !project.error && !project.loading
							? snapshot.projectDisplayName
							: undefined
					}
					headerLeftControlsPaddingClass={headerLeftControlsPaddingClass}
					t={t}
					projectSaveDialogOpen={project.projectSaveDialogOpen}
					setProjectSaveDialogOpen={project.setProjectSaveDialogOpen}
					projectSaveDialogDraft={project.projectSaveDialogDraft}
					setProjectSaveDialogDraft={project.setProjectSaveDialogDraft}
					projectSaveDialogInputRef={ui.projectSaveDialogInputRef}
					isSavingProjectDialog={project.isSavingProjectDialog}
					resolveProjectSaveDialog={lifecycle.resolveProjectSaveDialog}
					handleProjectSaveDialogSubmit={saveActions.handleProjectSaveDialogSubmit}
					unsavedChangesDialogOpen={project.unsavedChangesDialogOpen}
					setUnsavedChangesDialogOpen={project.setUnsavedChangesDialogOpen}
					unsavedChangesDialogActionLabel={project.unsavedChangesDialogActionLabel}
					resolveUnsavedChangesDialog={lifecycle.resolveUnsavedChangesDialog}
					projectBrowserOpen={project.projectBrowserOpen}
					dashboardInitialSection={dashboardInitialSection}
					setProjectBrowserOpen={project.setProjectBrowserOpen}
					projectLibraryEntries={project.projectLibraryEntries}
					projectLibraryLoading={project.projectLibraryLoading}
					projectLibraryError={project.projectLibraryError}
					onRetryLibraryLoad={projectController.refreshProjectLibrary}
					projectError={project.error}
					onLocateRecording={locateRecording}
					locatingRecording={retryingSource}
					projectErrorRecordingSource={project.videoSourcePath ?? undefined}
					projectErrorSource={
						project.currentProjectPath ?? project.videoSourcePath ?? undefined
					}
					onDeleteProjects={openActions.handleDeleteProjects}
					onRenameProject={saveActions.handleRenameLibraryProject}
					handleImportMediaOrProject={openActions.handleImportMediaOrProject}
					handleOpenProjectFromLibrary={(
						path: string,
						presentation: ProjectOpenPresentation,
					) =>
						openActions.handleOpenProjectFromLibrary(path, undefined, {
							showLoading: presentation.showLoading,
							waitForPreview: () =>
								new Promise<string | null>((resolve) => {
									setCompleteProjectOpen(() => (error: string | null) => {
										if (!error) presentation.animate();
										resolve(error);
									});
								}),
						})
					}
					nativeCaptureUnavailableModalOpen={ui.nativeCaptureUnavailableModalOpen}
					setNativeCaptureUnavailableModalOpen={ui.setNativeCaptureUnavailableModalOpen}
				/>
			</DashboardSettingsContext.Provider>
	);
	return (
		<>
			<LoadingTransition
				loading={editorLoading}
				prepareContent={awaitingEditorFrame && !project.loading}
				instant={Boolean(videoPath)}
				// A fresh Home has no editor to resume. Keep the hidden sidebar and
				// timeline from mounting cursor, wallpaper and preview work.
				deferContent={project.projectBrowserOpen && !project.videoPath}
				fallback={
					(project.loading && props.launchingSavedProject) ||
					(awaitingEditorFrame && project.currentProjectPath) ? (
						<ProjectLoadingStatus />
					) : !awaitingEditorFrame && getStartupView() === "home" ? (
						<HomeLoadingSkeleton />
					) : (
						<EditorLoadingSkeleton />
					)
				}
				className="h-screen overflow-hidden bg-editor-bg"
			>
				<div className="flex h-screen flex-col overflow-hidden bg-editor-bg text-foreground selection:bg-accent/20">
					<EditorHeader
						t={t}
						headerLeftControlsPaddingClass={headerLeftControlsPaddingClass}
						project={project}
						projectBrowserTriggerRef={ui.projectBrowserTriggerRef}
						projectNameInputRef={ui.projectNameInputRef}
						projectDisplayName={snapshot.projectDisplayName}
						videoPlaybackRef={ui.videoPlaybackRef}
						hasUnsavedChanges={hasUnsavedChanges}
						canUndo={history.canUndo}
						canRedo={history.canRedo}
						handleOpenProjectBrowser={() => openDashboard()}
						handleOpenRecordingHud={
							projectController.openActions.handleOpenRecordingHud
						}
						handleUndo={history.handleUndo}
						handleRedo={history.handleRedo}
						handleProjectNameSubmit={saveActions.handleProjectNameSubmit}
						closeProjectNameEditor={saveActions.closeProjectNameEditor}
						presets={presets}
						onOpenSettings={() => setAppSettingsOpen(true)}
						exportSettings={exportSettings}
						exportSession={exportSession}
						exportDimensions={exportDimensions}
						exportStatus={exportStatus}
						hasCaptionsForSidecar={hasCaptionsForSidecar}
						nvidiaCudaExportAvailable={nvidiaCudaExportAvailable}
						experimentalNvidiaCudaExport={experimentalNvidiaCudaExport}
						setExperimentalNvidiaCudaExport={setExperimentalNvidiaCudaExport}
						handleOpenExportDropdown={dialogActions.handleOpenExportDropdown}
						handleExportDropdownClose={dialogActions.handleExportDropdownClose}
						handleCancelExport={dialogActions.handleCancelExport}
						handleRetrySaveExport={dialogActions.handleRetrySaveExport}
						handleStartExportFromDropdown={dialogActions.handleStartExportFromDropdown}
						revealExportedFile={dialogActions.revealExportedFile}
					/>
					<div
						className="relative flex min-h-0 flex-1 flex-col"
						data-window-body
						onPointerDownCapture={(event) => {
							if ((event.target as HTMLElement).closest("[data-timeline-item]"))
								library.setOpen(false);
						}}
						onDragOver={(event) => {
							if (event.dataTransfer.types.includes(RECORDING_DRAG_TYPE)) {
								event.preventDefault();
								event.dataTransfer.dropEffect = "copy";
							}
						}}
						onDrop={(event) => {
							const path = event.dataTransfer.getData(RECORDING_DRAG_TYPE);
							if (!path) return;
							event.preventDefault();
							event.stopPropagation();
							const timelinePanel = (event.target as HTMLElement).closest(
								"[data-timeline-panel]",
							);
							let index: number | undefined;
							if (timelinePanel) {
								const clips = [
									...timelinePanel.querySelectorAll<HTMLElement>(
										'[data-timeline-item][data-variant="clip"]',
									),
								].sort(
									(a, b) => Number(a.dataset.startMs) - Number(b.dataset.startMs),
								);
								index = clips.findIndex((clip) => {
									const rect = clip.getBoundingClientRect();
									return event.clientX < rect.left + rect.width / 2;
								});
								if (index < 0) index = clips.length;
							}
							let paths: unknown;
							try {
								paths = JSON.parse(path);
							} catch {
								paths = [path];
							}
							if (
								Array.isArray(paths) &&
								paths.every(
									(value) => typeof value === "string" && value.length > 0,
								)
							)
								void library.addToTimeline(paths, index);
						}}
					>
						<div className="editor-workspace relative z-10 grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_auto] grid-rows-[minmax(0,1fr)_auto] pt-3">
							<EditorSidebar
								panelContent={
									library.open ? (
										<RecordingLibraryPanel
											library={library}
											onClose={() => {
												library.setOpen(false);
												addMenuTriggerRef.current?.focus();
											}}
										/>
									) : undefined
								}
								t={t}
								activeSection={ui.activeEffectSection}
								setActiveSection={selectInspectorSection}
								settingsPanelProps={{
									...settingsPanelProps,
									wallpaperGalleryEnabled:
										!project.projectBrowserOpen &&
										!appSettingsOpen &&
										!showProjectError,
									onClearZooms: clearAllZooms,
								}}
							/>
							<EditorPreviewPanel
								t={t}
								addMenuTriggerRef={addMenuTriggerRef}
								onOpenClips={() => library.setOpen(true)}
								onImportVideoFile={() => void library.importVideoFile()}
								canImportVideoFile={
									Boolean(project.videoSourcePath) &&
									!library.busy &&
									!library.importing
								}
								videoPath={project.videoPath}
								videoSourcePath={project.videoSourcePath}
								previewVersion={ui.previewVersion}
								aspectRatio={ui.aspectRatio}
								setAspectRatio={ui.setAspectRatio}
								previewAspectRatioValue={previewAspectRatioValue}
								videoPlaybackRef={ui.videoPlaybackRef}
								timelineRef={ui.timelineRef}
								timelineZoomPosition={timelineZoomPosition}
								currentTime={ui.currentTime}
								isExporting={exportSession.isExporting}
								isPlaying={ui.isPlaying}
								previewVolume={ui.previewVolume}
								appearance={appearance}
								timeline={timeline}
								audio={audio}
								projection={projection}
								playback={playback}
								zoomCommands={zoomCommands}
								annotationCommands={annotationCommands}
								effectiveCursorTelemetry={cursor.effectiveCursorTelemetry}
								effectiveShowCursor={effectiveShowCursor}
								handleOpenCropEditor={ui.handleOpenCropEditor}
								isCropping={ui.showCropModal}
								onCancelCrop={ui.handleCancelCropEditor}
								onDoneCrop={ui.handleCloseCropEditor}
								handleSaveAutoCaptionEdit={autoCaption.handleSaveAutoCaptionEdit}
								handleSelectAnnotation={handleSelectAnnotation}
								setDuration={ui.setDuration}
								isPreviewReady={ui.isPreviewReady}
								setIsPreviewReady={ui.setIsPreviewReady}
								setCurrentTime={ui.setCurrentTime}
								setIsPlaying={ui.setIsPlaying}
								setError={handlePreviewError}
							/>
						</div>
						<AutoZoomNudgeContext.Provider value={shouldNudgeAutoZooms}>
							<EditorTimelinePanel
								history={history}
								getAnnotationPlacement={() =>
									ui.videoPlaybackRef.current?.getAnnotationPlacement?.() ?? null
								}
								zoomPresentationOptions={appearance}
								panelRef={timelinePanelRef}
								timelineRef={ui.timelineRef}
								onTimelineZoomPositionChange={setTimelineZoomPosition}
								timeline={timeline}
								appearance={appearance}
								projection={projection}
								playback={playback}
								audio={audio}
								zoomCommands={zoomCommands}
								clipCommands={clipCommands}
								audioCommands={audioCommands}
								captionCommands={captionCommands}
								annotationCommands={annotationCommands}
								videoPath={project.videoPath}
								videoSourcePath={project.videoSourcePath}
								cursorTelemetrySourcePath={timeline.cursorTelemetrySourcePath}
								normalizedCursorTelemetry={cursor.normalizedCursorTelemetry}
								currentTime={ui.currentTime}
								handleSelectAnnotation={handleSelectAnnotation}
								onDuplicateSelectedRegion={editing.duplicateSelectedRegion}
								onCopySelectedRegion={editing.copySelectedRegion}
								onPasteCopiedRegion={editing.pasteCopiedRegion}
							/>
						</AutoZoomNudgeContext.Provider>
					</div>
					{library.importing && (
						<div
							className="fixed inset-0 z-[100] flex items-center justify-center bg-background/80"
							role="status"
							aria-live="polite"
						>
							<div className="border border-separator bg-background p-6 text-center">
								<p className="font-medium">{t("editor.cloud.addingVideo")}</p>
								<p className="mt-2 text-sm text-muted-foreground">
									{t("editor.cloud.preparingFootage")}
								</p>
								<Button
									className="mt-4"
									variant="ghost"
									size="sm"
									disabled={library.cancelling}
									onClick={() => void library.cancelImport()}
								>
									{t("common.actions.cancel", "Cancel")}
								</Button>
							</div>
						</div>
					)}
				</div>
			</LoadingTransition>
			{showProjectError && project.error && (
				<ProjectLoadError
					error={project.error}
					mediaFailureKind={mediaFailureKind}
					recordingSource={project.videoSourcePath ?? undefined}
					source={errorSource ?? undefined}
					onRetry={project.videoSourcePath ? () => void retrySource() : undefined}
					retrying={retryingSource}
					onLocate={locateRecording}
					onDismiss={() =>
						project.error &&
						setDismissedError({ message: project.error, source: errorSource })
					}
				/>
			)}

			{editorDialogs}
			<Toaster className="pointer-events-auto" />
		</>
	);
}
