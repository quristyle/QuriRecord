import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { ChoiceGroup, ChoiceItem } from "@/components/ui/choice-group";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useScopedT } from "@/contexts/I18nContext";
import {
	MULTI_ANNOTATION_SEPARATORS,
	type MultiAnnotationSeparator,
	splitMultiAnnotationText,
} from "./multiAnnotationText";

export type MultiAnnotationSubmit = {
	pieces: string[];
	separateTracks: boolean;
};

export function MultiAnnotationDialog({
	open,
	onOpenChange,
	onSubmit,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onSubmit: (result: MultiAnnotationSubmit) => void;
}) {
	const t = useScopedT("editor");
	const tCommon = useScopedT("common");
	const [text, setText] = useState("");
	const [separator, setSeparator] = useState<MultiAnnotationSeparator>("newline");
	const [separateTracks, setSeparateTracks] = useState(false);

	const pieces = useMemo(() => splitMultiAnnotationText(text, separator), [text, separator]);

	const separatorLabel: Record<MultiAnnotationSeparator, string> = {
		newline: t("multiAnnotation.separatorNewline", "Line break"),
		period: t("multiAnnotation.separatorPeriod", "Full stop"),
		pipe: t("multiAnnotation.separatorPipe", "Pipe"),
	};

	function handleOpenChange(next: boolean) {
		onOpenChange(next);
		// Keep the draft only while the dialog is up: reopening starts clean, so a
		// half-typed script never turns into annotations the next time around.
		if (!next) setText("");
	}

	return (
		<Dialog open={open} onOpenChange={handleOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>
						{t("multiAnnotation.title", "Add multiple annotations")}
					</DialogTitle>
					<DialogDescription className="text-muted-foreground">
						{t(
							"multiAnnotation.description",
							"Paste your text and choose what separates one annotation from the next.",
						)}
					</DialogDescription>
				</DialogHeader>

				<div className="mt-4 space-y-4">
					<textarea
						value={text}
						onChange={(event) => setText(event.target.value)}
						rows={6}
						aria-label={t("multiAnnotation.textLabel", "Annotation text")}
						placeholder={t("multiAnnotation.placeholder", "One annotation per line…")}
						className="w-full resize-y rounded-md border border-separator bg-transparent px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-accent"
					/>

					<div className="space-y-2">
						<Label className="text-xs text-muted-foreground">
							{t("multiAnnotation.separator", "Split by")}
						</Label>
						<ChoiceGroup
							type="single"
							value={separator}
							onValueChange={(value) =>
								setSeparator(value as MultiAnnotationSeparator)
							}
							className="grid grid-cols-3 gap-2"
							aria-label={t("multiAnnotation.separator", "Split by")}
						>
							{MULTI_ANNOTATION_SEPARATORS.map((value) => (
								<ChoiceItem key={value} value={value} title={separatorLabel[value]}>
									{separatorLabel[value]}
								</ChoiceItem>
							))}
						</ChoiceGroup>
					</div>

					<label className="flex items-center justify-between gap-3 py-1">
						<span className="text-xs text-muted-foreground">
							{t("multiAnnotation.separateTracks", "Give each one its own track")}
						</span>
						<Switch checked={separateTracks} onCheckedChange={setSeparateTracks} />
					</label>

					<p className="text-xs text-muted-foreground">
						{separateTracks
							? t(
									"multiAnnotation.summarySeparate",
									"{{count}} annotations, each on its own track at the playhead.",
									{ count: pieces.length },
								)
							: t(
									"multiAnnotation.summaryShared",
									"{{count}} annotations on one track, spread evenly across the timeline.",
									{ count: pieces.length },
								)}
					</p>
				</div>

				<DialogFooter className="mt-4 flex justify-end gap-2">
					<Button variant="ghost" onClick={() => handleOpenChange(false)}>
						{tCommon("actions.cancel", "Cancel")}
					</Button>
					<Button
						disabled={pieces.length === 0}
						onClick={() => {
							onSubmit({ pieces, separateTracks });
							handleOpenChange(false);
						}}
					>
						{t("multiAnnotation.confirm", "Add")}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
