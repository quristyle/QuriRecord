import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { buildPinnedFfmpeg, withPinnedFfmpegWorkspace } from "./build-pinned-ffmpeg.mjs";
import { assertFfmpegSourceClearance } from "./ffmpeg-source-clearance.mjs";
import { peContentHash } from "./pe-content-hash.mjs";

const root = process.cwd();
const { platform, arch } = process;
const suffix = platform === "win32" ? ".exe" : "";
const ffmpeg = path.join(root, "node_modules", "ffmpeg-static", `ffmpeg${suffix}`);
// Windows FFprobe is installed beside FFmpeg: a shared build leaves both
// executables importing the same libav DLLs, and on Windows those DLLs are only
// found next to the executable that loads them.
const ffprobe =
	platform === "win32"
		? path.join(path.dirname(ffmpeg), "ffprobe.exe")
		: path.join(path.dirname(ffmpeg), "ffprobe-qurirecord");
const locations = { ffmpeg, ffprobe };
const sources = `${ffmpeg}.sources`;
/** Drop shared libraries a previous pinned build left behind. */
async function removeStaleLibraries(directory, keep) {
	let previous;
	try {
		previous = JSON.parse(await fs.readFile(`${ffmpeg}.distribution.json`, "utf8"));
	} catch {
		return;
	}
	for (const name of Object.keys(previous?.libraryHashes ?? {})) {
		if (keep.has(name) || name !== path.basename(name)) continue;
		await fs.rm(path.join(directory, name), { force: true });
	}
}

async function install(work) {
	const { evidence, binaries, libraries, provenance } = await buildPinnedFfmpeg({
		root,
		platform,
		arch,
		work,
	});
	const noticeFiles = [
		"COPYING.GPLv3",
		"FFmpeg-LICENSE.md",
		"x264-COPYING",
		"libvpx-LICENSE",
		"zlib-LICENSE",
	];
	const license = (
		await Promise.all(noticeFiles.map((name) => fs.readFile(path.join(evidence, name), "utf8")))
	).join("\n\n");
	const readme =
		"FFmpeg and FFprobe were built together from pinned source under GPL-3.0-or-later. See ffmpeg/sources/build.json and the accompanying archives for exact build inputs.\n";
	const libraryDirectory = path.dirname(ffmpeg);
	await removeStaleLibraries(libraryDirectory, new Set(Object.keys(libraries)));
	for (const [name, source] of Object.entries(libraries)) {
		await fs.copyFile(source, path.join(libraryDirectory, name));
	}
	for (const [name, destination] of Object.entries(locations)) {
		await fs.mkdir(path.dirname(destination), { recursive: true });
		const bytes = await fs.readFile(binaries[name]);
		const sha256 = createHash("sha256").update(bytes).digest("hex");
		const contentSha256 = platform === "win32" ? peContentHash(bytes) : sha256;
		const manifest = { schemaVersion: 1, ...provenance, sha256, contentSha256 };
		await fs.writeFile(`${destination}.LICENSE`, license);
		await fs.writeFile(`${destination}.README`, readme);
		await fs.writeFile(
			`${destination}.distribution.json`,
			`${JSON.stringify(manifest, null, 2)}\n`,
		);
		await fs.copyFile(binaries[name], destination);
		await fs.chmod(destination, 0o755);
	}
	await fs.cp(evidence, sources, { recursive: true });
	assertFfmpegSourceClearance({ platform, arch, ffmpeg, ffprobe, sources });
	console.log(
		`[ffmpeg-source] Verified both binaries and their corresponding source at ${sources}`,
	);
}

try {
	await withPinnedFfmpegWorkspace(install);
} catch (error) {
	console.error(`[ffmpeg-source] ${error.message}`);
	process.exitCode = 1;
}
