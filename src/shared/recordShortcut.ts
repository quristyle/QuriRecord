/**
 * The global shortcut that presses the recording panel's record button while
 * QuriRecord sits in the tray. Stored as an Electron accelerator string, shared
 * by the main process (which registers it) and settings (which edits it).
 */

export const RECORD_SHORTCUT_KEY = "qurirecord.recordShortcut";

/** Super + Shift + Ctrl + S: Win+Shift+Ctrl+S on Windows, ⌘⇧⌃S on macOS. */
export const DEFAULT_RECORD_SHORTCUT = "Control+Shift+Super+S";

const MODIFIER_ORDER = ["Control", "Alt", "Shift", "Super"] as const;
type Modifier = (typeof MODIFIER_ORDER)[number];

const MODIFIER_ALIASES: Record<string, Modifier> = {
	control: "Control",
	ctrl: "Control",
	alt: "Alt",
	option: "Alt",
	shift: "Shift",
	super: "Super",
	meta: "Super",
	cmd: "Super",
	command: "Super",
};

const NAMED_KEYS = new Set([
	"Space",
	"Tab",
	"Enter",
	"Backspace",
	"Delete",
	"Insert",
	"Home",
	"End",
	"PageUp",
	"PageDown",
	"Up",
	"Down",
	"Left",
	"Right",
	"Plus",
	"PrintScreen",
]);

const PUNCTUATION_KEYS = new Set(["-", "=", "[", "]", "\\", ";", "'", ",", ".", "/", "`"]);

function normalizeKey(key: string): string | null {
	if (/^[a-z0-9]$/i.test(key)) return key.toUpperCase();
	if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(key)) return key.toUpperCase();
	if (/^num[0-9]$/i.test(key)) return `num${key.slice(3)}`;
	if (PUNCTUATION_KEYS.has(key)) return key;
	for (const named of NAMED_KEYS) if (named.toLowerCase() === key.toLowerCase()) return named;
	return null;
}

function isFunctionKey(key: string) {
	return /^F\d+$/.test(key);
}

/**
 * The canonical accelerator for a stored value, or null when it cannot be one.
 * A key needs at least one modifier, except the F keys: a bare letter held
 * globally would swallow it in every other app.
 */
export function normalizeRecordShortcut(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const parts = value
		.split("+")
		.map((part) => part.trim())
		// "Control++" — the plus key itself.
		.map((part, index, all) => (part === "" && index === all.length - 1 ? "Plus" : part))
		.filter(Boolean);
	if (parts.length === 0) return null;
	const modifiers = new Set<Modifier>();
	for (const part of parts.slice(0, -1)) {
		const modifier = MODIFIER_ALIASES[part.toLowerCase()];
		if (!modifier) return null;
		modifiers.add(modifier);
	}
	const key = normalizeKey(parts[parts.length - 1]);
	if (!key) return null;
	if (modifiers.size === 0 && !isFunctionKey(key)) return null;
	return [...MODIFIER_ORDER.filter((modifier) => modifiers.has(modifier)), key].join("+");
}

/**
 * What the app should register: the saved shortcut, nothing when it was
 * turned off (an empty string), and the default before anything was saved or
 * when the saved value is unreadable.
 */
export function resolveRecordShortcut(stored: unknown): string {
	if (stored === "") return "";
	return normalizeRecordShortcut(stored) ?? DEFAULT_RECORD_SHORTCUT;
}

const CODE_KEYS: Record<string, string> = {
	Space: "Space",
	Tab: "Tab",
	Enter: "Enter",
	NumpadEnter: "Enter",
	Backspace: "Backspace",
	Delete: "Delete",
	Insert: "Insert",
	Home: "Home",
	End: "End",
	PageUp: "PageUp",
	PageDown: "PageDown",
	ArrowUp: "Up",
	ArrowDown: "Down",
	ArrowLeft: "Left",
	ArrowRight: "Right",
	PrintScreen: "PrintScreen",
	Minus: "-",
	Equal: "=",
	BracketLeft: "[",
	BracketRight: "]",
	Backslash: "\\",
	Semicolon: ";",
	Quote: "'",
	Comma: ",",
	Period: ".",
	Slash: "/",
	Backquote: "`",
};

export type ShortcutKeyEvent = {
	code: string;
	ctrlKey: boolean;
	altKey: boolean;
	shiftKey: boolean;
	metaKey: boolean;
};

/**
 * The accelerator a key press spells, or null while only modifiers are held or
 * the key cannot be registered. Reads the physical key (code), so a Korean or
 * other non-Latin layout still records "S" rather than "ㄴ".
 */
export function acceleratorFromKeyEvent(event: ShortcutKeyEvent): string | null {
	const { code } = event;
	let key: string | undefined;
	const letter = /^Key([A-Z])$/.exec(code);
	const digit = /^Digit([0-9])$/.exec(code);
	const numpad = /^Numpad([0-9])$/.exec(code);
	if (letter) key = letter[1];
	else if (digit) key = digit[1];
	else if (numpad) key = `num${numpad[1]}`;
	else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) key = code;
	else key = CODE_KEYS[code];
	if (!key) return null;
	const modifiers: string[] = [];
	if (event.ctrlKey) modifiers.push("Control");
	if (event.altKey) modifiers.push("Alt");
	if (event.shiftKey) modifiers.push("Shift");
	if (event.metaKey) modifiers.push("Super");
	return normalizeRecordShortcut([...modifiers, key].join("+"));
}

/** Readable form for settings: "Ctrl + Shift + Super + S", or ⌃⇧⌘S on macOS. */
export function formatRecordShortcut(accelerator: string, platform: string): string {
	if (!accelerator) return "";
	const parts = accelerator.split("+");
	const key = parts.pop() ?? "";
	const mac = platform === "darwin";
	const names: Record<string, string> = mac
		? { Control: "⌃", Alt: "⌥", Shift: "⇧", Super: "⌘" }
		: {
				Control: "Ctrl",
				Alt: "Alt",
				Shift: "Shift",
				Super: platform === "win32" ? "Win" : "Super",
			};
	const keyLabel = key === "Plus" ? "+" : key.startsWith("num") ? `Num ${key.slice(3)}` : key;
	const labels = [...parts.map((part) => names[part] ?? part), keyLabel];
	return mac ? labels.join("") : labels.join(" + ");
}
