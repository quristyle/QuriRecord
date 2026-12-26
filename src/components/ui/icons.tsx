import type { LucideProps } from "lucide-react";
import {
	AlignCenterHorizontal as AlignCenterHorizontalGlyph,
	AlignLeft as AlignLeftGlyph,
	AlignRight as AlignRightGlyph,
	ArrowDown as ArrowDownGlyph,
	ArrowLeft as ArrowLeftGlyph,
	ArrowRight as ArrowRightGlyph,
	ArrowUp as ArrowUpGlyph,
	Bold as BoldGlyph,
	Bookmark,
	BrushCleaning,
	Camera as CameraGlyph,
	Captions,
	Check as CheckGlyph,
	ChevronDown,
	ChevronUp,
	CircleAlert,
	CircleCheck,
	CircleQuestionMark,
	Clapperboard,
	Crop as CropGlyph,
	Download,
	Ellipsis,
	EyeOff,
	Film,
	Folder,
	FolderOpen as FolderOpenGlyph,
	Frame,
	Gauge as GaugeGlyph,
	Globe as GlobeGlyph,
	GripVertical,
	Heart as HeartGlyph,
	House as HouseGlyph,
	Image as ImageGlyph,
	Info as InfoGlyph,
	Italic,
	Keyboard as KeyboardGlyph,
	Languages,
	Layers,
	ListFilter,
	ListPlus as ListPlusGlyph,
	Lock,
	LogOut,
	Maximize,
	Megaphone as MegaphoneGlyph,
	Merge,
	MessageCircle,
	Minus,
	Monitor,
	Mouse as MouseGlyph,
	MousePointer2,
	Music,
	Palette as PaletteGlyph,
	Pause as PauseGlyph,
	Pencil,
	Play as PlayGlyph,
	Plus as PlusGlyph,
	Puzzle,
	Rabbit as RabbitGlyph,
	RotateCcw,
	RotateCw,
	Save,
	Scan,
	Scissors as ScissorsGlyph,
	Search,
	Settings,
	Share2,
	SkipBack as SkipBackGlyph,
	SkipForward as SkipForwardGlyph,
	SlidersHorizontal as SlidersHorizontalGlyph,
	SquareArrowOutUpRight,
	SquareCheck,
	Sun,
	Timer,
	Trash2,
	Turtle as TurtleGlyph,
	Type,
	Underline,
	Upload,
	User as UserGlyph,
	Video,
	VideoOff,
	Volume1,
	Volume2,
	VolumeX,
	Wand,
	X as XGlyph,
	ZoomIn,
} from "lucide-react";
import type { ComponentType } from "react";

type IconProps = Omit<LucideProps, "ref"> & {
	weight?: "regular" | "bold" | "fill" | "duotone" | "thin" | "light";
	mirrored?: boolean;
};

// Lucide draws a single outline weight, so a caller that used to ask for a
// filled glyph gets a heavier stroke instead. Square caps and mitred joins keep
// the corners consistent with the rest of the interface.
//
// `fillable` marks the glyphs whose outline is one closed shape, where filling
// still reads as the icon rather than a blob. Those are the ones where filled
// carries meaning: a favourited wallpaper, a folder's colour, play and pause.
const lucide = (Icon: ComponentType<LucideProps>, fillable = false) => {
	const Wrapped = ({ weight, mirrored, style, ...props }: IconProps) => {
		const bold = weight === "fill" || weight === "bold";
		return (
			<Icon
				strokeWidth={bold ? 2.25 : 1.75}
				strokeLinecap="square"
				strokeLinejoin="miter"
				fill={bold && fillable ? "currentColor" : "none"}
				{...props}
				data-icon-style={bold ? "bold" : "linear"}
				style={mirrored ? { ...style, transform: "scaleX(-1)" } : style}
			/>
		);
	};
	Wrapped.displayName = `Lucide(${Icon.displayName ?? Icon.name ?? "Icon"})`;
	return Wrapped;
};

export const AlignCenterHorizontal = lucide(AlignCenterHorizontalGlyph);
export const AlignLeft = lucide(AlignLeftGlyph);
export const AlignRight = lucide(AlignRightGlyph);
export const ArrowClockwise = lucide(RotateCw);
export const ArrowClockwiseIcon = lucide(RotateCw);
export const ArrowCounterClockwise = lucide(RotateCcw);
export const ArrowDown = lucide(ArrowDownGlyph);
export const ArrowLeft = lucide(ArrowLeftGlyph);
export const ArrowRight = lucide(ArrowRightGlyph);
export const ArrowSquareOut = lucide(SquareArrowOutUpRight);
export const ArrowUp = lucide(ArrowUpGlyph);
export const ArrowsMerge = lucide(Merge);
export const BookmarkSimple = lucide(Bookmark, true);
export const BoundingBox = lucide(Maximize);
export const Broom = lucide(BrushCleaning);
export const Camera = lucide(CameraGlyph);
export const CaretDown = lucide(ChevronDown);
export const CaretUpIcon = lucide(ChevronUp);
export const ChatCircle = lucide(MessageCircle);
export const Check = lucide(CheckGlyph);
export const CheckCircle = lucide(CircleCheck);
export const CheckCircleIcon = lucide(CircleCheck);
export const CheckSquare = lucide(SquareCheck);
export const ClosedCaptioning = lucide(Captions);
export const Crop = lucide(CropGlyph);
export const Cursor = lucide(MousePointer2, true);
export const DesktopIcon = lucide(Monitor);
export const Disk = lucide(Save);
export const DotsSixVertical = lucide(GripVertical);
export const DotsThree = lucide(Ellipsis);
export const DownloadSimple = lucide(Download);
export const DownloadSimpleIcon = lucide(Download);
export const EyeSlash = lucide(EyeOff);
export const FilmSlate = lucide(Clapperboard);
export const FilmStrip = lucide(Film);
export const FolderOpen = lucide(FolderOpenGlyph);
export const FolderSimple = lucide(Folder, true);
export const FrameCorners = lucide(Frame);
export const FunnelSimple = lucide(ListFilter);
export const ListPlus = lucide(ListPlusGlyph);
export const Gauge = lucide(GaugeGlyph);
export const Gear = lucide(Settings);
export const GearSix = lucide(Settings);
export const Globe = lucide(GlobeGlyph);
export const Heart = lucide(HeartGlyph, true);
export const House = lucide(HouseGlyph);
export const Image = lucide(ImageGlyph);
export const ImageSquare = lucide(ImageGlyph);
export const Info = lucide(InfoGlyph);
export const Keyboard = lucide(KeyboardGlyph);
export const LayersIcon = lucide(Layers);
export const LockKey = lucide(Lock);
export const MagicWand = lucide(Wand);
export const MagnifyingGlass = lucide(Search);
export const MagnifyingGlassPlus = lucide(ZoomIn);
export const Megaphone = lucide(MegaphoneGlyph);
export const MinusIcon = lucide(Minus);
export const MonitorIcon = lucide(Monitor);
export const Mouse = lucide(MouseGlyph);
export const MusicNotes = lucide(Music);
export const Palette = lucide(PaletteGlyph);
export const Pause = lucide(PauseGlyph, true);
export const PauseIcon = lucide(PauseGlyph, true);
export const Pen = lucide(Pencil);
export const Play = lucide(PlayGlyph, true);
export const PlayIcon = lucide(PlayGlyph, true);
export const Plus = lucide(PlusGlyph);
export const PuzzlePiece = lucide(Puzzle);
export const Question = lucide(CircleQuestionMark);
export const Rabbit = lucide(RabbitGlyph);
export const CaptureTarget = lucide(Scan);
export const Scissors = lucide(ScissorsGlyph);
export const ShareNetwork = lucide(Share2);
export const SignOut = lucide(LogOut);
export const SkipBack = lucide(SkipBackGlyph, true);
export const SkipForward = lucide(SkipForwardGlyph, true);
export const SlidersHorizontal = lucide(SlidersHorizontalGlyph);
export const SpeakerHigh = lucide(Volume2);
export const SpeakerLow = lucide(Volume1);
export const SpeakerX = lucide(VolumeX);
export const SunIcon = lucide(Sun);
export const TextB = lucide(BoldGlyph);
export const TextItalic = lucide(Italic);
export const TextT = lucide(Type);
export const TextUnderline = lucide(Underline);
export const TimerIcon = lucide(Timer);
export const TranslateIcon = lucide(Languages);
export const Trash = lucide(Trash2);
export const Turtle = lucide(TurtleGlyph);
export const UploadSimple = lucide(Upload);
export const User = lucide(UserGlyph);
export const VideoCamera = lucide(Video);
export const VideoCameraIcon = lucide(Video);
export const VideoCameraSlashIcon = lucide(VideoOff);
export const WarningCircle = lucide(CircleAlert);
export const WarningCircleIcon = lucide(CircleAlert);
export const X = lucide(XGlyph);
export const XIcon = lucide(XGlyph);

// Trim to playhead: the cut line, the part of the clip that stays, and an arrow
// pointing into the cut from the side that is removed. Drawn on Lucide's 24px
// grid with the same stroke so it sits beside the rest of the set.
const trimIcon =
	(mirrored: boolean) =>
	({ weight: _weight, mirrored: _mirrored, size = 24, ...props }: IconProps) => (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={1.75}
			strokeLinecap="square"
			strokeLinejoin="miter"
			{...props}
			style={{ ...props.style, ...(mirrored ? { transform: "scaleX(-1)" } : {}) }}
		>
			<path d="M9 4V20" />
			<rect x="12" y="7" width="9" height="10" />
			<path d="M3 12H7M5.5 10L7.5 12L5.5 14" />
		</svg>
	);
export const TrimStart = trimIcon(false);
export const TrimEnd = trimIcon(true);
