import {
	createContext,
	Fragment,
	type KeyboardEvent,
	type ReactNode,
	useContext,
	useEffect,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { ChoiceGroup, ChoiceItem } from "@/components/ui/choice-group";
import {
	BoundingBox,
	CaretDown,
	FolderSimple,
	Gauge,
	GearSix,
	Keyboard,
	Palette,
	VideoCamera,
} from "@/components/ui/icons";
import { SlidingHighlightGroup } from "@/components/ui/sliding-highlight";
import { useI18n } from "@/contexts/I18nContext";
import { useScrollFade } from "./settings/useScrollFade";

export type SettingsSection =
	| "appearance"
	| "application"
	| "general"
	| "shortcuts"
	| "shortcutsEditable"
	| "shortcutsFixed"
	| "permissions"
	| "motion"
	| "recording"
	| "files";

/**
 * The rail is two levels deep. A parent holds no settings of its own: it is the
 * heading its leaves already carried inside the pane, lifted into navigation so
 * each leaf is short enough to read without scrolling.
 */
const sectionChildren: Partial<Record<SettingsSection, SettingsSection[]>> = {
	general: ["appearance", "application", "files"],
	shortcuts: ["shortcutsEditable", "shortcutsFixed"],
};

export function settingsSectionChildren(section: SettingsSection) {
	return sectionChildren[section];
}

/** A parent resolves to its first leaf; a leaf resolves to itself. */
function settingsSectionLeaf(section: SettingsSection) {
	return sectionChildren[section]?.[0] ?? section;
}

/** True when `category`, as written by a content block, covers the active leaf. */
function covers(category: SettingsSection, active: SettingsSection | null) {
	if (active === null) return false;
	return category === active || (sectionChildren[category]?.includes(active) ?? false);
}

/** Only the top level of the rail carries an icon; leaves are indented instead. */
const categoryIcons: Partial<Record<SettingsSection, typeof GearSix>> = {
	appearance: Palette,
	application: GearSix,
	general: GearSix,
	shortcuts: Keyboard,
	shortcutsEditable: Keyboard,
	shortcutsFixed: Keyboard,
	permissions: BoundingBox,
	motion: Gauge,
	recording: VideoCamera,
	files: FolderSimple,
};
const SettingsCategoryContext = createContext<SettingsSection | null>(null);

export function useSettingsCategoryActive(category: SettingsSection) {
	return covers(category, useContext(SettingsCategoryContext));
}

/** The exact leaf on screen, for content that differs between sibling leaves. */
export function useSettingsCategory() {
	return useContext(SettingsCategoryContext);
}

/** Dashboard and editor share the same controls and category selection. */
export function SettingsSections({
	children,
	categories,
	variant = "choices",
	initialCategory = "general",
}: {
	children: ReactNode;
	categories: SettingsSection[];
	variant?: "choices" | "tabs";
	initialCategory?: SettingsSection;
}) {
	const { t } = useI18n();
	const labels: Record<SettingsSection, string> = {
		appearance: t("settings.appPreferences.appearance", "Appearance"),
		application: t("settings.dashboard.application", "Application"),
		general: t("settings.categories.general", "General"),
		shortcuts: t("settings.categories.shortcuts", "Shortcuts"),
		shortcutsEditable: t("dialogs.shortcutsConfig.configurable", "Configurable"),
		shortcutsFixed: t("dialogs.shortcutsConfig.fixed", "Fixed"),
		permissions: t("settings.categories.permissions", "Permissions"),
		motion: t("settings.categories.motion", "Motion"),
		recording: t("settings.categories.recording", "Recording"),
		files: t("settings.appPreferences.storage", "Storage"),
	};
	const parent = useContext(SettingsCategoryContext);
	const [selected, setSelected] = useState<SettingsSection>(initialCategory);
	useEffect(() => setSelected(initialCategory), [initialCategory]);
	const [narrow, setNarrow] = useState(() => window.matchMedia("(max-width: 680px)").matches);
	useEffect(() => {
		const query = window.matchMedia("(max-width: 680px)");
		const update = () => setNarrow(query.matches);
		query.addEventListener("change", update);
		return () => query.removeEventListener("change", update);
	}, []);
	const navigation = useRef<HTMLDivElement>(null);
	const panel = useRef<HTMLDivElement>(null);
	const treeId = useId();
	const panelId = `${treeId}-panel`;
	const [focusedKey, setFocusedKey] = useState<SettingsSection>();
	const available = categories;
	const leaves = available.flatMap((category) => sectionChildren[category] ?? [category]);
	const requested = settingsSectionLeaf(selected);
	const active = leaves.includes(requested) ? requested : leaves[0];
	const scrollFade = useScrollFade(panel, active);
	// Only the parent of the active leaf stays open, so the rail never grows taller
	// than the pane it navigates.
	const walkable: SettingsSection[] = [];
	for (const category of available) {
		walkable.push(category);
		const children = sectionChildren[category];
		if (children?.includes(active)) walkable.push(...children);
	}
	const tabbable = focusedKey && walkable.includes(focusedKey) ? focusedKey : active;
	// A leaf label alone ("Fixed") is not a useful name for the pane, so a nested
	// leaf announces the parent it sits under.
	const activeParent = available.find((category) => sectionChildren[category]?.includes(active));
	const activePath = activeParent ? `${labels[activeParent]} · ${labels[active]}` : labels[active];
	useLayoutEffect(() => {
		if (active && panel.current) panel.current.scrollTop = 0;
		if (narrow) {
			navigation.current
				?.querySelector('[role="treeitem"][aria-selected="true"]')
				?.scrollIntoView({ block: "nearest", inline: "nearest" });
		}
	}, [active, narrow]);
	// A leaf that is only now being revealed does not exist until this commit.
	useLayoutEffect(() => {
		if (!focusedKey || !navigation.current?.contains(document.activeElement)) return;
		const item = navigation.current.querySelector<HTMLElement>(
			`[data-settings-tree-item="${focusedKey}"]`,
		);
		if (item && item !== document.activeElement) item.focus();
	}, [focusedKey]);
	if (parent) return <div className="settings-section-flow space-y-6">{children}</div>;
	if (variant === "tabs") {
		const activate = (category: SettingsSection) => {
			setFocusedKey(category);
			// Re-selecting an open parent would throw the reader back to its first
			// leaf, so an open parent only ever grants focus.
			if (sectionChildren[category]?.includes(active)) return;
			setSelected(category);
		};
		const move = (event: KeyboardEvent<HTMLDivElement>) => {
			const forward = narrow ? "ArrowRight" : "ArrowDown";
			const backward = narrow ? "ArrowLeft" : "ArrowUp";
			const enter = narrow ? "ArrowDown" : "ArrowRight";
			const leave = narrow ? "ArrowUp" : "ArrowLeft";
			const from = walkable.indexOf(tabbable);
			let next: SettingsSection | undefined;
			if (event.key === forward) next = walkable[Math.min(from + 1, walkable.length - 1)];
			else if (event.key === backward) next = walkable[Math.max(from - 1, 0)];
			else if (event.key === "Home") next = walkable[0];
			else if (event.key === "End") next = walkable[walkable.length - 1];
			else if (event.key === enter) next = sectionChildren[tabbable]?.[0];
			else if (event.key === leave)
				next = available.find((category) =>
					sectionChildren[category]?.includes(tabbable),
				);
			else return;
			if (!next) return;
			event.preventDefault();
			activate(next);
		};
		const item = (category: SettingsSection, level: 1 | 2, position: number, size: number) => {
			const children = level === 1 ? sectionChildren[category] : undefined;
			const expanded = children?.includes(active) ?? false;
			const Icon = level === 1 ? categoryIcons[category] : undefined;
			const current = !children && category === active;
			return (
				<button
					type="button"
					role="treeitem"
					id={`${treeId}-${category}`}
					data-settings-tree-item={category}
					className={`settings-tree-item${level === 2 ? " settings-tree-item--leaf" : ""}`}
					aria-level={level}
					aria-posinset={position}
					aria-setsize={size}
					aria-expanded={children ? expanded : undefined}
					aria-owns={expanded ? `${treeId}-${category}-group` : undefined}
					aria-selected={children ? undefined : current}
					aria-controls={children ? undefined : panelId}
					tabIndex={tabbable === category ? 0 : -1}
					onClick={() => activate(category)}
					onFocus={() => setFocusedKey(category)}
				>
					{Icon && (
						<Icon
							aria-hidden="true"
							weight={current || expanded ? "fill" : "regular"}
							className="size-[18px] shrink-0"
						/>
					)}
					<span>{labels[category]}</span>
					{children && (
						<CaretDown
							aria-hidden="true"
							className="settings-tree-caret size-3.5 shrink-0"
						/>
					)}
				</button>
			);
		};
		return (
			<SettingsCategoryContext.Provider value={active}>
				<div
					className="dashboard-settings-tabs"
					data-orientation={narrow ? "horizontal" : "vertical"}
				>
					<div ref={navigation} className="dashboard-settings-navigation">
						<h1 className="dashboard-settings-title">
							<span>{t("settings.dashboard.title", "Settings")}</span>
						</h1>
						<SlidingHighlightGroup
							className="sliding-tabs-list"
							items='[role="treeitem"]'
							selection
						>
							<div
								role="tree"
								aria-label={t("settings.categories.label", "Settings sections")}
								aria-orientation={narrow ? "horizontal" : "vertical"}
								className="dashboard-settings-tab-list"
								onKeyDown={move}
							>
								{available.map((category, index) => {
									const children = sectionChildren[category];
									const expanded = children?.includes(active) ?? false;
									return (
										<Fragment key={category}>
											{item(category, 1, index + 1, available.length)}
											{children && expanded && (
												<div
													role="group"
													id={`${treeId}-${category}-group`}
													aria-labelledby={`${treeId}-${category}`}
													className="settings-tree-group"
												>
													{children.map((child, childIndex) => (
														<Fragment key={child}>
															{item(
																child,
																2,
																childIndex + 1,
																children.length,
															)}
														</Fragment>
													))}
												</div>
											)}
										</Fragment>
									);
								})}
							</div>
						</SlidingHighlightGroup>
					</div>
					<div
						ref={panel}
						id={panelId}
						role="region"
						tabIndex={0}
						aria-label={t("settings.categories.panel", "{{category}} settings", {
							category: activePath,
						})}
						className="dashboard-settings-tab-panel space-y-6 scroll-shadow scroll-shadow--vertical scroll-shadow--fade [--scroll-shadow-size:32px]"
						data-settings-section={active}
						data-scroll-shadow-mode={scrollFade}
					>
						{children}
					</div>
				</div>
			</SettingsCategoryContext.Provider>
		);
	}
	return (
		<SettingsCategoryContext.Provider value={active}>
			<div className="space-y-6">
				<ChoiceGroup
					aria-label={t("settings.categories.label", "Settings sections")}
					value={active}
					onValueChange={(value) => setSelected(value as SettingsSection)}
					size="sm"
				>
					{leaves.map((category) => (
						<ChoiceItem key={category} value={category}>
							{labels[category]}
						</ChoiceItem>
					))}
				</ChoiceGroup>
				<div
					role="region"
					aria-label={t("settings.categories.panel", "{{category}} settings", {
						category: labels[active],
					})}
					className="space-y-6"
				>
					{children}
				</div>
			</div>
		</SettingsCategoryContext.Provider>
	);
}

export function SettingsCategory({
	category,
	children,
}: {
	category: SettingsSection | SettingsSection[];
	children: ReactNode;
}) {
	const active = useContext(SettingsCategoryContext);
	const visible = Array.isArray(category)
		? category.some((entry) => covers(entry, active))
		: covers(category, active);
	// Mount on first visit, then retain drafts and loaded preferences across tabs.
	const [visited, setVisited] = useState(false);
	if (visible && !visited) setVisited(true);
	if (!visible && !visited) return null;
	return (
		<div hidden={!visible} className="settings-category space-y-6">
			{children}
		</div>
	);
}
