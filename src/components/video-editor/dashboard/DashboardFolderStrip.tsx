import { Button } from "@/components/ui/button";
import { House, Plus } from "@/components/ui/icons";
import { SlidingHighlight } from "@/components/ui/sliding-highlight";
import { useI18n as useUiLocale } from "@/contexts/I18nContext";
import { FolderRow } from "./FolderRow";
import type { DashboardProps } from "./types";
import type { DashboardModel } from "./useDashboardModel";
import { FOLDER_COLORS } from "./useProjectFolders";

/**
 * Home navigation as one horizontal row: all projects, the folders, and the
 * action that adds one. It replaces the old left sidebar, so it keeps that
 * landmark's label. The row wraps rather than scrolls, so every folder stays a
 * reachable drop target for a dragged project.
 */
export function DashboardFolderStrip({
	folders,
	save,
	addToFolder,
	section,
	setSection,
	metadata,
	update,
}: Pick<
	DashboardProps & DashboardModel,
	"folders" | "save" | "addToFolder" | "section" | "setSection" | "metadata" | "update"
>) {
	const { t: uiText } = useUiLocale();
	return (
		<nav
			aria-label={uiText("ui.libraryNavigation")}
			className="sliding-highlight-group sliding-highlight-neutral flex shrink-0 flex-wrap items-center gap-1 px-4 pb-2 lg:px-6 [--sliding-selection-opacity:70%]"
		>
			<SlidingHighlight
				items=":scope > button, :scope > .folder-row"
				selection
				previewSelection
			/>
			<Button
				variant="ghost"
				aria-current={section === "projects" ? "page" : undefined}
				onClick={() => setSection("projects")}
				className={`h-8 shrink-0 gap-2 px-2.5 text-[13px] ${
					section === "projects" ? "bg-default/70 font-medium" : "text-muted-foreground"
				}`}
			>
				<House weight="fill" className="size-4" aria-hidden="true" />
				{uiText("ui.home")}
			</Button>
			{folders.map((folder) => (
				<FolderRow
					key={folder.id}
					folder={folder}
					active={section === folder.id}
					onDropProject={(path) => addToFolder(path, folder.id)}
					onSelect={() => setSection(folder.id)}
					onChange={(next) =>
						save((current) =>
							current.map((item) =>
								item.id === next.id
									? {
											...item,
											name: next.name !== folder.name ? next.name : item.name,
											color:
												next.color !== folder.color
													? next.color
													: item.color,
										}
									: item,
							),
						)
					}
					onRemove={() => {
						save((current) => current.filter((item) => item.id !== folder.id));
						if (section === folder.id) setSection("projects");
					}}
					colors={metadata.colors}
					onColors={(colors) => update({ ...metadata, colors })}
				/>
			))}
			<Button
				variant="ghost"
				size="icon"
				className="size-8 min-w-8 shrink-0 text-muted-foreground"
				title={uiText("ui.newFolder")}
				aria-label={uiText("ui.newFolder")}
				onClick={() =>
					save((current) => {
						let name = uiText("ui.untitledFolder"),
							index = 1;
						while (current.some((folder) => folder.name === name))
							name = uiText("ui.untitledFolderNumber", undefined, {
								number: index++,
							});
						return [
							...current,
							{
								id: crypto.randomUUID(),
								name,
								color: FOLDER_COLORS[0],
								paths: [],
							},
						];
					})
				}
			>
				<Plus className="size-4" aria-hidden="true" />
			</Button>
		</nav>
	);
}
