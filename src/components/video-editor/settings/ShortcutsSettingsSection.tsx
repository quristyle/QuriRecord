import { useSettingsCategory, useSettingsCategoryActive } from "../SettingsSections";
import { ShortcutsConfigDialog } from "../ShortcutsConfigDialog";

export function ShortcutsSettingsSection() {
	const active = useSettingsCategoryActive("shortcuts");
	// One editor across both leaves keeps a single draft of the bindings.
	const section = useSettingsCategory() === "shortcutsFixed" ? "fixed" : "configurable";
	return <ShortcutsConfigDialog inline active={active} section={section} />;
}
