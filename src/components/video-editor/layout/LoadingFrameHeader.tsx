import { Skeleton } from "@heroui/react";
import { AppFrameHeader } from "./AppFrameHeader";

/** Reserve exactly the breadcrumb and actions the loaded header draws, so the
 * first paint does not shift. */
export function LoadingFrameHeader({ home = false }: { home?: boolean }) {
	return (
		<AppFrameHeader>
			<div
				aria-hidden="true"
				className="loading-frame-start flex min-w-0 items-center gap-3 overflow-hidden"
			>
				{!home && (
					<>
						<Skeleton className="loading-home-button shrink-0" />
						<Skeleton className="loading-title" />
					</>
				)}
			</div>
			<div aria-hidden="true" className="loading-header-end flex items-center gap-3">
				{home && <Skeleton className="loading-settings" />}
				{!home && (
					<>
						<Skeleton className="loading-history" />
						<Skeleton className="loading-publish" />
					</>
				)}
			</div>
		</AppFrameHeader>
	);
}
