import { Modal } from "@heroui/react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { GearSix } from "@/components/ui/icons";
import { SlidingHighlight } from "@/components/ui/sliding-highlight";
import { useI18n as useUiLocale } from "@/contexts/I18nContext";
import { beginAppOperation, recordAppDiagnostic } from "@/lib/feedback/diagnostics";
import { AppFrameHeader } from "../layout/AppFrameHeader";
import { DashboardFilters } from "./DashboardFilters";
import { DashboardFolderStrip } from "./DashboardFolderStrip";
import { DashboardGrid } from "./DashboardGrid";
import { DashboardLibraryActions } from "./DashboardLibraryActions";
import { DashboardToolbar } from "./DashboardToolbar";
import type { DashboardProps } from "./types";
import { useDashboardModel } from "./useDashboardModel";
export function Dashboard(props: DashboardProps) {
	const { t: uiText } = useUiLocale();
	const model = useDashboardModel(props);
	const { section } = model;
	const { open } = props;
	useEffect(() => {
		if (!open) return;
		const kind = /^(projects|raw|settings)$/.test(section) ? section : "folder";
		recordAppDiagnostic(`Home section shown kind=${kind}`);
		const operation = beginAppOperation("home.show-section");
		operation.step(kind);
		operation.finish("succeeded");
	}, [open, section]);
	const view = { ...props, ...model };
	return (
		<>
			<Modal isOpen={props.open} onOpenChange={props.onOpenChange}>
				<Modal.Backdrop
					isKeyboardDismissDisabled
					variant="transparent"
					className="app-frame-overlay dashboard-page-overlay"
				>
					<Modal.Container
						size="full"
						className="app-frame-container dashboard-page-container"
					>
						<Modal.Dialog
							aria-label={uiText("ui.projectsDashboard")}
							className="dashboard-surface dashboard-shell flex h-full flex-col gap-0 bg-background p-0 text-foreground"
						>
							<AppFrameHeader>
								{/* The library toolbar owns the section name; this side keeps the
								    drag region and the room the traffic lights need. */}
								<div
									aria-hidden="true"
									className={`flex min-w-0 items-center gap-2 ${props.headerLeftControlsPaddingClass ?? ""}`}
								/>
								<div className="sliding-highlight-group flex items-center gap-3">
									<SlidingHighlight items=".button--ghost" />
									<Button
										variant="ghost"
										size="icon"
										className="size-9 shrink-0 text-muted-foreground"
										aria-current={
											model.section === "settings" ? "page" : undefined
										}
										title={uiText("ui.settings")}
										aria-label={uiText("ui.settings")}
										onClick={() => model.openSettings()}
									>
										<GearSix
											weight="fill"
											className="size-[18px]"
											aria-hidden="true"
										/>
									</Button>
									{props.editorTitle && (
										<Button
											variant="ghost"
											size="sm"
											className="h-9 min-w-0 max-w-48 gap-1 text-muted-foreground"
											title={uiText("ui.resumeProject", undefined, {
												name: props.editorTitle,
											})}
											aria-label={uiText("ui.resumeProject", undefined, {
												name: props.editorTitle,
											})}
											onClick={() => props.onOpenChange(false)}
										>
											<span className="shrink-0">{uiText("ui.resume")}</span>
											<span className="min-w-0 truncate">
												{props.editorTitle}
											</span>
										</Button>
									)}
								</div>
							</AppFrameHeader>
							<div
								data-home-content
								data-window-body
								className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
							>
								{model.section !== "settings" && (
									<>
										<DashboardToolbar
											key={model.section}
											{...view}
											compact
											title={model.activeFolder?.name}
											selecting={model.selecting}
											optionsActive={
												model.period !== "all" ||
												model.sort !== "recent" ||
												model.sortDirection !== "desc"
											}
										>
											<DashboardFilters
												{...view}
												onCleanup={() => model.setCleanupOpen(true)}
											/>
										</DashboardToolbar>
									</>
								)}
								{/* Always mounted: it is the way back to every project, from a
								    folder view and from Settings alike. */}
								<DashboardFolderStrip {...view} />
								<DashboardGrid {...view} />
							</div>
							<div role="status" className="sr-only">
								{model.openingProject && uiText("ui.loadingProject")}
							</div>
						</Modal.Dialog>
					</Modal.Container>
				</Modal.Backdrop>
			</Modal>
			{props.open && <DashboardLibraryActions model={model} projects={props.entries} />}
		</>
	);
}
