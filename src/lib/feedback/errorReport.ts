import { collectFeedbackDiagnostics, redactDiagnostic } from "./diagnostics";

/**
 * A local crash report. It used to be uploaded to the support backend; that
 * backend went away with accounts, so the report is only shown to the user in
 * the crash screen's "Technical details" panel.
 */
export interface AppErrorReport {
	schemaVersion: number;
	format: "mp4" | "gif" | "unknown";
	context: string;
	error: string;
	logs: string;
}

export async function buildErrorReport(
	error: string,
	context = "application",
	format: AppErrorReport["format"] = "unknown",
): Promise<AppErrorReport> {
	return {
		schemaVersion: 2,
		format,
		context,
		error: redactDiagnostic(error) || "Unknown error",
		logs: await collectFeedbackDiagnostics(),
	};
}
