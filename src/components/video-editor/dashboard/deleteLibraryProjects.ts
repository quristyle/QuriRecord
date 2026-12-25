/**
 * Delete projects and the source recordings behind them.
 *
 * This used to remove the cloud copy first so a failed remote request could not
 * orphan a shared video. Cloud sharing was removed, so the delete is local only.
 */
export async function deleteLibraryProjectsWithMedia({
	paths,
	removeLocal,
}: {
	paths: string[];
	removeLocal: (paths: string[], options: { includeSources: boolean }) => Promise<string[]>;
}) {
	const errors: string[] = [];
	const deleted = paths.length ? await removeLocal(paths, { includeSources: true }) : [];
	return { deleted, errors };
}
