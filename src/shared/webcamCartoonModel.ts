/** The author's own words, shown before anything is downloaded. */
export type WebcamCartoonModelNotice = {
	id: string;
	title: string;
	author: string;
	license: string;
	licenseUrl: string;
	projectUrl: string;
	sizeBytes: number;
};

export type WebcamCartoonModelProgress = {
	status: "idle" | "downloading" | "downloaded" | "error";
	progress: number;
	path?: string | null;
	error?: string;
};

export type WebcamCartoonModelState = {
	success: boolean;
	exists: boolean;
	path: string | null;
	model: WebcamCartoonModelNotice;
	error?: string;
};
