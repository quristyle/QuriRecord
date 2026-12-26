import { Checkbox, Dropdown } from "@heroui/react";
import { Globe } from "@/components/ui/icons";
import { motion, useReducedMotion } from "motion/react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenuShortcut, SlidingDropdownMenu } from "@/components/ui/dropdown-menu";
import { Check, DotsThree, FolderSimple, Plus } from "@/components/ui/icons";
import {
	isContextMenuKey,
	isMenuTextTarget,
	useContextDropdown,
} from "@/components/ui/use-context-dropdown";
import type { VirtualGridItemProps } from "@/components/ui/virtual-grid";
import { useI18n as useUiLocale } from "@/contexts/I18nContext";
import { uiEntrance } from "@/lib/uiSpring";
import type { ProjectLibraryEntry } from "../ProjectBrowserDialog";
import {
	hasSelectionModifier,
	type SelectionModifiers,
	selectionModifiers,
} from "./librarySelection";
import { useMenuDeleteKey } from "./librarySelectionKeys";
import { ProjectFolderChips } from "./ProjectFolderChips";
import { ProjectPreviewGlass } from "./ProjectPreviewGlass";
import { ProjectThumbnail } from "./ProjectThumbnail";
import { PROJECT_DRAG_TYPE } from "./projectDrag";
import { RawThumbnail } from "./RawRecordings";
import type { DashboardProps } from "./types";
import type { DashboardModel } from "./useDashboardModel";
import "./ProjectCard.css";

type Props = Pick<
	DashboardProps & DashboardModel,
	| "busy"
	| "selecting"
	| "selected"
	| "selectCard"
	| "openEntry"
	| "run"
	| "onRenameProject"
	| "folders"
	| "save"
	| "assignFolder"
> & {
	entry: ProjectLibraryEntry;
	itemProps?: VirtualGridItemProps;
	opening?: boolean;
	quietDetails?: boolean;
	webUrl?: string;
	webReady?: boolean;
	onDelete?: () => void;
};
export function ProjectCard({
	webUrl,
	webReady = true,
	onDelete,
	entry,
	itemProps,
	opening = false,
	quietDetails = false,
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
}: Props) {
	const { locale, t: uiText } = useUiLocale();
	const centerTitle = quietDetails;
	const [durationTarget, setDurationTarget] = useState<HTMLSpanElement | null>(null);
	const [hovering, setHovering] = useState(false);
	const [dragging, setDragging] = useState(false);
	const suppressClickUntil = useRef(0);
	const [editing, setEditing] = useState(false);
	const renaming = useRef(false);
	const [name, setName] = useState(entry.name);
	const assignedFolders = folders.filter((folder) => folder.paths.includes(entry.path));
	const folder = assignedFolders[0];
	const reduceMotion = useReducedMotion();
	const metadataLayout = {
		layout: !webUrl && !reduceMotion ? ("position" as const) : false,
		layoutDependency: JSON.stringify(assignedFolders.map(({ id, name }) => [id, name])),
		transition: { layout: uiEntrance },
	};
	const primaryActionRef = useRef<HTMLButtonElement>(null);
	const optionsRef = useRef<HTMLButtonElement>(null);
	const contextMenu = useContextDropdown();
	const isSelected = selected.includes(entry.path);
	const deleteLabel = webUrl
		? uiText("ui.deleteRecording")
		: entry.rawSource
			? uiText("ui.deleteSourceFilesAction")
			: uiText("ui.deleteProject");
	useMenuDeleteKey({
		open: contextMenu.dropdownProps.isOpen,
		onDelete: busy ? undefined : onDelete,
		onClose: () => contextMenu.dropdownProps.onOpenChange(false),
	});
	// The checkbox reports a boolean, so the click's modifiers are read beside it.
	const pickModifiers = useRef<SelectionModifiers>({});
	const pick = (event: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }) =>
		selectCard(entry.path, selectionModifiers(event));
	const rename = () => {
		if (renaming.current) return;
		renaming.current = true;
		void run(async () => {
			if (!name.trim() || name.trim() === entry.name) {
				setEditing(false);
				return;
			}
			const target = await onRenameProject(entry.path, name.trim());
			save((current) =>
				current.map((folder) => ({
					...folder,
					paths: folder.paths.map((path) => (path === entry.path ? target : path)),
				})),
			);
			setEditing(false);
		}).finally(() => {
			renaming.current = false;
		});
	};
	return (
		<li
			{...itemProps}
			data-quiet-project={quietDetails || undefined}
			className="group relative min-w-0"
			onKeyDownCapture={(event) => {
				const button = primaryActionRef.current;
				if (button && event.target === button && isContextMenuKey(event))
					contextMenu.openAt(event, button);
			}}
			onContextMenu={(event) => {
				if (
					event.defaultPrevented ||
					editing ||
					dragging ||
					!event.currentTarget.contains(event.target as Node) ||
					isMenuTextTarget(event.target)
				)
					return;
				const target = primaryActionRef.current?.disabled
					? optionsRef.current
					: primaryActionRef.current;
				if (target) contextMenu.openAt(event, target);
			}}
		>
			{contextMenu.anchor}
			<Button
				ref={primaryActionRef}
				variant="ghost"
				disabled={busy || (Boolean(webUrl) && !webReady)}
				aria-label={entry.name}
				aria-current={!webUrl && !entry.rawSource && entry.isCurrent ? "true" : undefined}
				onPointerEnter={(event) => {
					if (event.pointerType === "mouse") setHovering(true);
				}}
				onPointerLeave={() => setHovering(false)}
				onFocus={() => setHovering(true)}
				onBlur={() => setHovering(false)}
				onClick={(event) => {
					if (Date.now() < suppressClickUntil.current) return;
					if (selecting || hasSelectionModifier(selectionModifiers(event))) {
						pick(event);
						return;
					}
					openEntry(entry, event.detail > 0 && !webUrl ? event.currentTarget : undefined);
				}}
				aria-pressed={selecting ? isSelected : undefined}
				className={`project-preview-glass relative block h-auto w-full min-w-0 p-0 transition-none focus-visible:ring-2 focus-visible:ring-accent ${dragging ? "opacity-50" : ""}`}
			>
				<div
					className="w-full rounded-[inherit]"
					draggable={!webUrl && !entry.rawSource && !busy && !selecting && !editing}
					onDragStart={(event) => {
						if (webUrl || entry.rawSource || busy || selecting || editing) {
							event.preventDefault();
							return;
						}
						event.dataTransfer.setData(PROJECT_DRAG_TYPE, entry.path);
						event.dataTransfer.effectAllowed = "move";
						setHovering(false);
						setDragging(true);
						suppressClickUntil.current = Number.POSITIVE_INFINITY;
					}}
					onDragEnd={() => {
						setDragging(false);
						suppressClickUntil.current = Date.now() + 250;
					}}
				>
					{entry.rawSource ? (
						<RawThumbnail
							entry={entry.rawSource}
							active={hovering && !dragging && !selecting && !busy}
							durationTarget={centerTitle ? durationTarget : undefined}
						/>
					) : (
						<ProjectThumbnail
							key={`${entry.thumbnailPath}-${entry.updatedAt}`}
							revision={entry.updatedAt}
							path={entry.thumbnailPath}
							videoSource={
								webUrl && webReady
									? new URL(`/v/${entry.path}`, webUrl).href
									: undefined
							}
							projectPath={webUrl ? undefined : entry.path}
							previewActive={!webUrl && hovering && !dragging && !selecting && !busy}
							durationTarget={centerTitle ? durationTarget : undefined}
						/>
					)}
					<ProjectPreviewGlass />
					{opening && (
						<div
							aria-hidden="true"
							className="pointer-events-none absolute inset-0 z-10 rounded-[inherit] bg-default"
							data-project-thumbnail-loading
						>
							<div className="loading-preview-stage h-full">
								<span className="loading-qurirecord-mark" />
							</div>
						</div>
					)}
				</div>
			</Button>
			{!webUrl && (
				// A sibling of the card button, not a child: a checkbox cannot nest in one.
				<span
					data-project-reveal={selecting || isSelected ? undefined : true}
					className="absolute start-2 top-2 z-20"
					onPointerDownCapture={(event) => {
						pickModifiers.current = selectionModifiers(event);
					}}
					onKeyDownCapture={() => {
						pickModifiers.current = {};
					}}
				>
					<Checkbox
						aria-label={uiText("ui.selectNamed", undefined, { name: entry.name })}
						isSelected={isSelected}
						isDisabled={busy}
						onChange={() => selectCard(entry.path, pickModifiers.current)}
					>
						<Checkbox.Content>
							<Checkbox.Control className="size-5 border-foreground/20 bg-background/90 shadow-sm">
								<Checkbox.Indicator />
							</Checkbox.Control>
						</Checkbox.Content>
					</Checkbox>
				</span>
			)}
			<div className="relative flex min-w-0 items-start justify-between gap-3 pt-3">
				<div data-project-caption className="min-w-0 flex-1">
					{editing ? (
						<form
							onSubmit={(event) => {
								event.preventDefault();
								rename();
							}}
						>
							<input
								autoFocus
								onFocus={(event) => event.currentTarget.select()}
								aria-label={
									entry.rawSource
										? uiText("ui.rawFileName")
										: uiText("ui.projectName")
								}
								className={`inline-project-name w-full pr-9 text-sm font-medium ${centerTitle ? "h-5" : "h-6"}`}
								value={name}
								disabled={busy}
								maxLength={120}
								onChange={(event) => setName(event.target.value)}
								onBlur={rename}
								onKeyDown={(event) => {
									if (event.key === "Escape") {
										event.preventDefault();
										setEditing(false);
									}
								}}
							/>
						</form>
					) : (
						<button
							type="button"
							disabled={busy || (Boolean(webUrl) && !webReady)}
							aria-label={
								selecting
									? uiText("ui.selectNamed", undefined, { name: entry.name })
									: uiText("ui.openNamed", undefined, { name: entry.name })
							}
							aria-pressed={selecting ? isSelected : undefined}
							onClick={(event) =>
								selecting || hasSelectionModifier(selectionModifiers(event))
									? pick(event)
									: openEntry(entry)
							}
							title={entry.name}
							className={`block w-full text-sm font-medium leading-5 text-foreground disabled:opacity-50 ${centerTitle ? "px-8 text-center" : "pr-9 text-left"}`}
						>
							<span
								className={
									centerTitle ? "block truncate" : "line-clamp-2 break-words"
								}
							>
								{entry.name}
							</span>
						</button>
					)}
					<div
						data-project-details
						data-project-reveal
						className={`mt-1.5 flex min-w-0 items-center gap-x-2 ${!webUrl ? "h-6 justify-center" : "min-h-6 flex-wrap gap-y-1"}`}
					>
						<motion.p
							{...metadataLayout}
							className={`text-xs text-muted-foreground tabular-nums ${!webUrl ? "min-w-0 truncate" : "shrink-0 whitespace-nowrap"}`}
						>
							{centerTitle && (
								<span className="project-card-duration" ref={setDurationTarget} />
							)}
							{new Date(entry.updatedAt).toLocaleDateString(locale, {
								month: "short",
								day: "numeric",
								year: centerTitle ? "numeric" : undefined,
							})}
						</motion.p>
						{webUrl && (
							<Globe
								aria-label={uiText("ui.webProject")}
								className="size-3.5 text-muted-foreground"
							/>
						)}
						{webUrl && !webReady && (
							<span className="text-xs text-muted-foreground">
								{uiText("ui.incompleteUpload")}
							</span>
						)}
						{!webUrl && (
							<motion.div
								{...metadataLayout}
								className={`flex max-w-max items-center gap-1.5 ${assignedFolders.length ? "min-w-[min(4.5rem,100%)] flex-1" : ""}`}
							>
								{assignedFolders.length > 0 && (
									<ProjectFolderChips
										folders={assignedFolders}
										name={entry.name}
										onRemove={(id) => assignFolder(entry.path, id)}
									/>
								)}
								<Dropdown>
									<Button
										variant="ghost"
										size="icon"
										aria-label={uiText("ui.addFolderTo", undefined, {
											name: entry.name,
										})}
										title={uiText("ui.addFolder")}
										className="size-6 min-w-6 shrink-0 p-0 text-muted-foreground"
									>
										<Plus className="size-3" />
									</Button>
									<Dropdown.Popover>
										<SlidingDropdownMenu
											aria-label={uiText("ui.assignProjectFolder")}
										>
											{folders.map((item) => (
												<Dropdown.Item
													key={item.id}
													id={item.id}
													textValue={item.name}
													onAction={() =>
														assignFolder(entry.path, item.id)
													}
												>
													<FolderSimple
														weight="fill"
														style={{ color: item.color }}
													/>
													{item.name}
													{item.paths.includes(entry.path) && (
														<Check className="size-3" />
													)}
												</Dropdown.Item>
											))}
											{folder && (
												<Dropdown.Item
													id="remove"
													onAction={() =>
														assignFolder(entry.path, "none")
													}
												>
													{uiText("ui.removeFromAllFolders")}
												</Dropdown.Item>
											)}
											{!folders.length && (
												<Dropdown.Item id="empty" isDisabled>
													{uiText("ui.createAFolderInTheSidebar")}
												</Dropdown.Item>
											)}
										</SlidingDropdownMenu>
									</Dropdown.Popover>
								</Dropdown>
							</motion.div>
						)}
					</div>
				</div>
				<Dropdown {...contextMenu.dropdownProps}>
					<Button
						ref={optionsRef}
						variant="ghost"
						size="icon"
						aria-label={uiText("ui.optionsFor", undefined, { name: entry.name })}
						data-project-reveal
						className={`absolute right-0 size-8 min-w-8 text-muted-foreground ${centerTitle ? "top-1.5" : "top-3"}`}
					>
						<DotsThree weight="bold" className={centerTitle ? "size-4" : "size-5"} />
					</Button>
					<Dropdown.Popover {...contextMenu.popoverProps}>
						<SlidingDropdownMenu
							aria-label={uiText("ui.projectOptions")}
							autoFocus="first"
						>
							<Dropdown.Item
								id="open"
								isDisabled={Boolean(webUrl) && !webReady}
								onAction={() => openEntry(entry)}
							>
								{webUrl
									? uiText("ui.openLink")
									: entry.rawSource
										? uiText("ui.previewFile")
										: uiText("ui.openProject")}
							</Dropdown.Item>
							{!webUrl && (
								<>
									<Dropdown.Item
										id="rename"
										onAction={() => {
											setName(entry.name);
											requestAnimationFrame(() =>
												requestAnimationFrame(() => setEditing(true)),
											);
										}}
									>
										{uiText("ui.rename")}
									</Dropdown.Item>
									<Dropdown.Item
										aria-label={
											entry.rawSource
												? uiText("ui.showNamedInFolder", undefined, {
														name: entry.name,
													})
												: undefined
										}
										id="reveal"
										onAction={() =>
											void run(async () => {
												await window.electronAPI.revealInFolder(entry.path);
											})
										}
									>
										{uiText("ui.showInFolder")}
									</Dropdown.Item>
								</>
							)}
							{onDelete && (
								<Dropdown.Item
									id="delete"
									variant="danger"
									className="flex items-center justify-between gap-4 text-danger"
									isDisabled={busy}
									textValue={deleteLabel}
									aria-keyshortcuts="Delete D"
									onAction={onDelete}
								>
									<span>{deleteLabel}</span>
									<DropdownMenuShortcut>
										{uiText("ui.deleteShortcut")}
									</DropdownMenuShortcut>
								</Dropdown.Item>
							)}
						</SlidingDropdownMenu>
					</Dropdown.Popover>
				</Dropdown>
			</div>
		</li>
	);
}
