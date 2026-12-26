import { ProgressBar } from "@heroui/react";
import { Button } from "@/components/ui/button";
import { ChoiceGroup, ChoiceItem } from "@/components/ui/choice-group";
import { SliderControl } from "../SliderControl";
import type { WebcamOverlaySettings } from "../types";
import {
	isNeutralWebcamCartoon,
	resolveWebcamCartoon,
	resolveWebcamCartoonMode,
	resolveWebcamMlCartoon,
	WEBCAM_CARTOON_ML_BLEND_RANGE,
	WEBCAM_CARTOON_RANGE,
} from "../webcamCartoon";
import { SectionLabel } from "./SettingsSectionLabel";
import { useSettingsTranslations } from "./useSettingsTranslations";
import { useWebcamCartoonModel } from "./useWebcamCartoonModel";

/**
 * Its own component because the model's presence is state, and the panel around
 * it is read as a plain tree by the settings tests.
 */
export function WebcamCartoonSettings({
	webcam,
	updateWebcam,
}: {
	webcam?: WebcamOverlaySettings;
	updateWebcam: (patch: Partial<WebcamOverlaySettings>) => void;
}) {
	const { tSettings, t } = useSettingsTranslations();
	const cartoon = resolveWebcamCartoon(webcam);
	const cartoonMode = resolveWebcamCartoonMode(webcam);
	const mlCartoon = resolveWebcamMlCartoon(webcam);
	const cartoonModel = useWebcamCartoonModel(cartoonMode === "ml");
	// A project keeps its mode when the model is gone; the panel says what draws instead.
	const fallbackReason =
		cartoonModel.error ??
		(cartoonMode === "ml" && !cartoonModel.exists
			? tSettings("effects.webcamCartoonModelNotDownloaded", "not downloaded")
			: null);

	return (
		<div className="flex flex-col gap-3">
			<div className="flex items-center justify-between gap-3">
				<SectionLabel>{tSettings("effects.webcamCartoon", "Cartoon")}</SectionLabel>
				{isNeutralWebcamCartoon(webcam) ? null : (
					<Button
						variant="ghost"
						size="sm"
						className="text-xs text-muted"
						type="button"
						onClick={() =>
							updateWebcam({
								cartoonAmount: undefined,
								cartoonOutlineWidth: undefined,
								cartoonOutlineThreshold: undefined,
								cartoonPalette: undefined,
								cartoonMode: undefined,
								cartoonMlBlend: undefined,
							})
						}
					>
						{t("common.actions.reset", "Reset")}
					</Button>
				)}
			</div>
			<ChoiceGroup
				aria-label={tSettings("effects.webcamCartoonMode", "Mode")}
				value={cartoonMode}
				onValueChange={(value) =>
					updateWebcam({ cartoonMode: value === "ml" ? "ml" : undefined })
				}
			>
				<ChoiceItem value="shader">
					{tSettings("effects.webcamCartoonModeShader", "Shader")}
				</ChoiceItem>
				<ChoiceItem value="ml" isDisabled={!cartoonModel.exists}>
					{tSettings("effects.webcamCartoonModeModel", "Model")}
					{cartoonModel.exists ? null : (
						<span className="ml-1.5 text-muted-foreground">
							{tSettings("effects.webcamCartoonModelNotDownloaded", "not downloaded")}
						</span>
					)}
				</ChoiceItem>
			</ChoiceGroup>
			{cartoonMode === "ml" ? (
				<SliderControl
					label={tSettings("effects.webcamCartoonMlBlend", "Blend")}
					value={mlCartoon.blend}
					min={WEBCAM_CARTOON_ML_BLEND_RANGE.min}
					max={WEBCAM_CARTOON_ML_BLEND_RANGE.max}
					step={0.01}
					onChange={(v) => updateWebcam({ cartoonMlBlend: v })}
					formatValue={(v) => `${Math.round(v * 100)}%`}
				/>
			) : (
				<>
					<SliderControl
						label={tSettings("effects.webcamCartoonAmount", "Amount")}
						value={cartoon.cartoonAmount}
						min={WEBCAM_CARTOON_RANGE.cartoonAmount.min}
						max={WEBCAM_CARTOON_RANGE.cartoonAmount.max}
						step={0.01}
						onChange={(v) => updateWebcam({ cartoonAmount: v })}
						formatValue={(v) => `${Math.round(v * 100)}%`}
					/>
					<SliderControl
						label={tSettings("effects.webcamCartoonOutlineWidth", "Line width")}
						value={cartoon.cartoonOutlineWidth}
						min={WEBCAM_CARTOON_RANGE.cartoonOutlineWidth.min}
						max={WEBCAM_CARTOON_RANGE.cartoonOutlineWidth.max}
						step={0.01}
						onChange={(v) => updateWebcam({ cartoonOutlineWidth: v })}
						formatValue={(v) => `${Math.round(v * 100)}%`}
					/>
					<SliderControl
						label={tSettings("effects.webcamCartoonOutlineThreshold", "Line threshold")}
						value={cartoon.cartoonOutlineThreshold}
						min={WEBCAM_CARTOON_RANGE.cartoonOutlineThreshold.min}
						max={WEBCAM_CARTOON_RANGE.cartoonOutlineThreshold.max}
						step={0.01}
						onChange={(v) => updateWebcam({ cartoonOutlineThreshold: v })}
						formatValue={(v) => `${Math.round(v * 100)}%`}
					/>
					<SliderControl
						label={tSettings("effects.webcamCartoonSkinTint", "Skin tint")}
						value={cartoon.cartoonPalette}
						min={WEBCAM_CARTOON_RANGE.cartoonPalette.min}
						max={WEBCAM_CARTOON_RANGE.cartoonPalette.max}
						step={0.01}
						onChange={(v) => updateWebcam({ cartoonPalette: v })}
						formatValue={(v) => `${Math.round(v * 100)}%`}
					/>
				</>
			)}
			{cartoonModel.supported && cartoonModel.notice ? (
				<div className="flex flex-col gap-2 rounded-lg bg-content2 p-3">
					<p className="text-[11px] leading-relaxed text-muted-foreground">
						{cartoonModel.notice.title} · {cartoonModel.notice.author}
					</p>
					{cartoonModel.exists ? null : (
						<p className="text-[11px] leading-relaxed text-muted-foreground">
							{tSettings(
								"effects.webcamCartoonModelLicense",
								"Downloading accepts the author's terms:",
							)}{" "}
							{cartoonModel.notice.license}
						</p>
					)}
					{fallbackReason ? (
						<p className="text-[11px] leading-relaxed text-danger">
							{tSettings(
								"effects.webcamCartoonModelFallback",
								"The model cannot draw the camera, so the shader does instead. {{error}}",
								{ error: fallbackReason },
							)}
						</p>
					) : null}
					{cartoonModel.downloading ? (
						<ProgressBar
							aria-label={tSettings(
								"effects.webcamCartoonModelDownloading",
								"Downloading the cartoon model",
							)}
							value={cartoonModel.progress}
						>
							<ProgressBar.Track>
								<ProgressBar.Fill />
							</ProgressBar.Track>
						</ProgressBar>
					) : (
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="h-7 self-start px-2 text-xs text-muted-foreground"
							onClick={
								cartoonModel.exists ? cartoonModel.remove : cartoonModel.download
							}
						>
							{cartoonModel.exists
								? tSettings("effects.webcamCartoonModelDelete", "Delete model")
								: tSettings(
										"effects.webcamCartoonModelDownload",
										"Download model ({{size}} MB)",
										{
											size: Math.round(
												cartoonModel.notice.sizeBytes / 1_000_000,
											),
										},
									)}
						</Button>
					)}
				</div>
			) : null}
		</div>
	);
}
