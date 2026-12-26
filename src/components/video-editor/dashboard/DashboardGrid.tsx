import { useMemo, useRef } from "react";
import { LocalizedError } from "@/components/feedback/LocalizedError";
import { Button } from "@/components/ui/button";
import { ImageSquare } from "@/components/ui/icons";
import { VirtualGrid } from "@/components/ui/virtual-grid";
import { useI18n as useUiLocale } from "@/contexts/I18nContext";
import { errorSourceName, projectLoadError } from "../project/projectLoadError";
import { useScrollFade } from "../settings/useScrollFade";
import { DashboardSettings } from "./DashboardSettings";
import { LibrarySkeleton } from "./LibrarySkeleton";
import { libraryGridClassName } from "./libraryView";
import { useLibrarySelectionKeys } from "./librarySelectionKeys";
import { ProjectCard } from "./ProjectCard";
import { RawPreview } from "./RawRecordings";
import { RecordNewButton } from "./RecordNewButton";
import type { DashboardProps } from "./types";

import type { DashboardModel } from "./useDashboardModel";

const libraryItemKey = (entry: DashboardModel["visible"][number] | null) =>
	entry?.path ?? "record-new";
const estimateCardHeight = (width: number) => width * 0.75 + 62;
export function DashboardGrid({
	onImportFile,
	initialLibraryLoading,
	loading,
	libraryError,
	onRetryLibraryLoad,
	isRaw,
	rawPreview,
	setRawPreview,
	rawLoading,
	rawError,
	refreshRaw,
	error,
	errorSource,
	errorRecordingSource,
	onLocateRecording,
	locatingRecording,
	section,
	settingsCategory,
	settingsRequest,
	visible,
	busy,
	selecting,
	selectCard,
	clearSelection,
	onRenameProject,
	folders,
	save,
	assignFolder,
	selected,
	openEntry,
	openingProject,
	hasContentFilters,
	activeFolder,
	clearFilters,
	run,
	deleteEntries,
}: Pick<
	DashboardProps & DashboardModel,
	| "loading"
	| "initialLibraryLoading"
	| "libraryError"
	| "onRetryLibraryLoad"
	| "onImportFile"
	| "isRaw"
	| "rawPreview"
	| "setRawPreview"
	| "rawLoading"
	| "rawError"
	| "refreshRaw"
	| "error"
	| "errorSource"
	| "errorRecordingSource"
	| "onLocateRecording"
	| "locatingRecording"
	| "section"
	| "settingsCategory"
	| "settingsRequest"
	| "visible"
	| "busy"
	| "selecting"
	| "selectCard"
	| "clearSelection"
	| "onRenameProject"
	| "folders"
	| "save"
	| "assignFolder"
	| "selected"
	| "openEntry"
	| "openingProject"
	| "hasContentFilters"
	| "activeFolder"
	| "clearFilters"
	| "deleteEntries"
	| "run"
>) {
	const { t: uiText } = useUiLocale();
	const scrollRef = useRef<HTMLElement>(null);
	const scrollFade = useScrollFade(scrollRef, section);
	// Keep the bottom fade while letting previews stay clear up to the library toolbar.
	const startFadeOverride = "[--scroll-shadow-start-fade:0px]!";
	const showLibrarySkeleton = isRaw ? rawLoading && !visible.length : initialLibraryLoading;
	const showRecordTile = section === "projects" && !hasContentFilters && !selecting;
	const libraryItems = useMemo(
		() => (showRecordTile ? [null, ...visible] : visible),
		[showRecordTile, visible],
	);
	const showEmptyState =
		section !== "settings" &&
		!showLibrarySkeleton &&
		!visible.length &&
		!(isRaw ? rawError : error || libraryError);
	const selectionLive = section !== "settings" && (selecting || selected.length > 0);
	useLibrarySelectionKeys({
		scopeRef: scrollRef,
		enabled: selectionLive && !busy,
		paths: selected,
		onDelete: (paths) => void deleteEntries(paths),
		onClear: clearSelection,
	});
	return (
		<>
			<main
				ref={scrollRef}
				data-scroll-shadow-mode={section === "settings" ? undefined : scrollFade}
				onPointerDown={(event) => {
					// A press on the bare grid — padding or the gap between cards — drops
					// the selection the way a photo library does.
					if (!selectionLive || !(event.target instanceof Element)) return;
					if (event.target.closest("li, button, a, input, [role='dialog']")) return;
					clearSelection();
				}}
				className={
					section === "settings"
						? "dashboard-settings-page flex min-h-0 flex-1 flex-col overflow-hidden px-7 lg:px-10"
						: `custom-scrollbar scroll-shadow scroll-shadow--vertical scroll-shadow--fade [--scroll-shadow-size:24px] min-h-0 flex-1 overflow-y-auto px-4 pb-8 lg:px-6 ${startFadeOverride}`
				}
			>
				{error && (
					<div className="mb-4 border border-danger/20 bg-danger/5 p-4 text-sm">
						<p role="alert" className="text-danger">
							{projectLoadError(error).title}
							{errorSource ? `: ${errorSourceName(errorSource)}` : ""}
						</p>
						<p className="mt-2 text-muted-foreground">
							{projectLoadError(error).description}
						</p>
						{errorRecordingSource && errorRecordingSource !== errorSource && (
							<p className="mt-2 select-text break-words text-muted-foreground">
								{uiText("ui.recordingSource", "Recording: {{name}}", {
									name: errorSourceName(errorRecordingSource),
								})}
							</p>
						)}
						<div className="mt-3 flex flex-wrap items-center gap-2">
							{onLocateRecording && (
								<Button
									variant="secondary"
									size="sm"
									onClick={onLocateRecording}
									disabled={locatingRecording}
								>
									{uiText("notifications.locateRecording", "Locate recording")}
								</Button>
							)}
						</div>
						<details className="mt-2 text-muted-foreground">
							<summary className="cursor-pointer">{uiText("ui.showDetails")}</summary>
							<p className="mt-2 break-words">{error}</p>
						</details>
					</div>
				)}
				{isRaw && rawError && section !== "settings" && (
					<div className="mb-4 flex items-center justify-between gap-3 border border-danger/20 bg-danger/5 p-4">
						<p role="alert" className="text-sm text-danger">
							<LocalizedError error={rawError} />
						</p>
						<Button
							variant="secondary"
							disabled={rawLoading}
							onClick={() => void refreshRaw()}
						>
							{rawLoading ? uiText("ui.retrying") : uiText("ui.retryLoadingRawFiles")}
						</Button>
					</div>
				)}
				{!isRaw && libraryError && section !== "settings" && (
					<div className="mb-4 flex items-start justify-between gap-3 border border-danger/20 bg-danger/5 p-4">
						<div role="alert" className="min-w-0 text-sm text-danger">
							<LocalizedError
								error={libraryError}
								summary={uiText("ui.couldNotLoadProjects")}
							/>
						</div>
						{onRetryLibraryLoad && (
							<Button
								variant="secondary"
								disabled={loading}
								onClick={() => void onRetryLibraryLoad()}
							>
								{loading
									? uiText("ui.retrying")
									: uiText("ui.retryLoadingProjects")}
							</Button>
						)}
					</div>
				)}
				{section === "settings" ? (
					<DashboardSettings
						key={settingsRequest}
						initialCategory={settingsCategory}
						onImportFile={onImportFile}
					/>
				) : showLibrarySkeleton ? (
					<LibrarySkeleton home />
				) : libraryItems.length ? (
					<VirtualGrid
						items={libraryItems}
						getKey={libraryItemKey}
						estimateItemHeight={estimateCardHeight}
						scrollRef={scrollRef}
						label={isRaw ? uiText("ui.rawFiles") : uiText("ui.yourProjects")}
						gridClassName={libraryGridClassName}
						renderItem={(entry, itemProps) =>
							entry ? (
								<ProjectCard
									key={entry.path}
									itemProps={itemProps}
									opening={openingProject === entry.path}
									quietDetails
									onDelete={() => void deleteEntries([entry.path])}
									{...{
										entry,
										busy,
										selecting,
										selected,
										selectCard,
										openEntry,
										run,
										onRenameProject,
										folders,
										save,
										assignFolder,
									}}
								/>
							) : (
								<li
									key={libraryItemKey(null)}
									{...itemProps}
									data-record-new-tile
									className="min-w-0 pb-[30px]"
								>
									<RecordNewButton tile busy={busy} run={run} />
								</li>
							)
						}
					/>
				) : null}
				{showEmptyState && (
					<div className="flex min-h-64 flex-col items-center justify-center gap-3 py-8 text-center text-sm text-muted-foreground">
						<ImageSquare
							aria-hidden="true"
							weight="fill"
							className="size-8 opacity-30"
						/>
						<h2 className="text-base font-medium text-foreground">
							{hasContentFilters
								? isRaw
									? uiText("ui.noMatchingRawFiles")
									: uiText("ui.noMatchingProjects")
								: activeFolder
									? uiText("ui.thisFolderIsEmpty")
									: isRaw
										? uiText("ui.noRawRecordingsYet")
										: uiText("ui.noProjectsYet")}
						</h2>
						<p className="max-w-md">
							{hasContentFilters
								? uiText("ui.tryADifferentSearchOrClearFiltersTo")
								: activeFolder
									? uiText("ui.addFilesToFolder", undefined, {
											name: activeFolder.name,
										})
									: isRaw
										? uiText("ui.startARecordingToKeepTheOriginalScreen")
										: uiText("ui.recordYourFirstVideoOrImportAnExisting")}
						</p>
						{hasContentFilters ? (
							<Button variant="secondary" onClick={clearFilters}>
								{uiText("ui.clearFilters")}
							</Button>
						) : activeFolder ? (
							<Button variant="secondary" onClick={clearFilters}>
								{isRaw
									? uiText("ui.viewAllRawFiles")
									: uiText("ui.viewAllProjects")}
							</Button>
						) : (
							<div className="mt-2 flex flex-wrap justify-center gap-2">
								{isRaw ? (
									<RecordNewButton busy={busy} run={run} />
								) : (
									<Button
										variant="secondary"
										disabled={busy}
										onClick={() => void run(onImportFile)}
									>
										{uiText("ui.importVideo")}
									</Button>
								)}
							</div>
						)}
					</div>
				)}
				<RawPreview entry={rawPreview} onClose={() => setRawPreview(null)} />
			</main>
		</>
	);
}
