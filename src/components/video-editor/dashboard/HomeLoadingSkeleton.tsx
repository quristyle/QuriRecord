import { Skeleton } from "@heroui/react";
import { useI18n as useUiLocale } from "@/contexts/I18nContext";
import { LoadingFrameHeader } from "../layout/LoadingFrameHeader";
import { LibrarySkeleton } from "./LibrarySkeleton";
import { libraryToolbarClassName } from "./libraryView";

/** Match the Home toolbar, folder strip and project cards while startup loads. */
export function HomeLoadingSkeleton() {
	const { t: uiText } = useUiLocale();
	return (
		<div
			role="status"
			aria-label={uiText("ui.loadingHome")}
			aria-busy="true"
			className="dashboard-shell flex h-screen flex-col overflow-hidden bg-background text-foreground"
		>
			<span className="sr-only">{uiText("ui.loadingHome2")}</span>
			<LoadingFrameHeader home />
			<div
				data-loading-home-panel
				aria-hidden="true"
				className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
			>
				<header className={libraryToolbarClassName}>
					<div className="flex h-8 items-center">
						<Skeleton className="h-5 w-32" />
					</div>
					<div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
						<Skeleton className="h-8 w-44 max-w-full xl:w-52" />
						<Skeleton className="home-import h-8 shrink-0" />
					</div>
				</header>
				<div
					data-loading-home-strip
					className="flex shrink-0 items-center gap-1 px-4 pb-2 lg:px-6"
				>
					<Skeleton className="h-8 w-20" />
					<Skeleton className="size-8" />
				</div>
				<div className="overflow-hidden px-4 pb-8 lg:px-6">
					<LibrarySkeleton home />
				</div>
			</div>
		</div>
	);
}
