import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * Bumps the version, commits it and pushes the `v<version>` tag that
 * .github/workflows/release.yml builds from.
 *
 * Deliberately uses git only: the GitHub release itself is created by CI, so a
 * maintainer without the `gh` CLI installed can still ship. scripts/create-release.mjs
 * stays for the manual `gh release create` path.
 */

const RELEASE_TYPES = new Set(["major", "minor", "patch"]);
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function printUsage() {
	console.error(`Usage:
  node scripts/release.mjs <patch|minor|major> [options]
  node scripts/release.mjs --version <x.y.z> [options]

Options:
  --remote <name>   Remote to push to (default: origin)
  --branch <name>   Branch that may be released from (default: the remote's HEAD, else main)
  --dry-run         Print what would happen and change nothing

Examples:
  npm run release -- patch
  npm run release -- --version 2.1.0
  npm run release -- minor --dry-run
`);
}

function parseArgs(argv) {
	const parsed = {
		release: "",
		version: "",
		remote: "origin",
		branch: "",
		dryRun: false,
	};

	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		switch (arg) {
			case "--version":
				parsed.version = argv[++i] ?? "";
				break;
			case "--remote":
				parsed.remote = argv[++i] ?? "";
				break;
			case "--branch":
				parsed.branch = argv[++i] ?? "";
				break;
			case "--dry-run":
				parsed.dryRun = true;
				break;
			case "--help":
			case "-h":
				printUsage();
				process.exit(0);
				break;
			default:
				if (!RELEASE_TYPES.has(arg)) {
					throw new Error(`Unknown argument: ${arg}`);
				}
				if (parsed.release) {
					throw new Error("Pass only one of patch, minor or major");
				}
				parsed.release = arg;
		}
	}

	if (parsed.release && parsed.version) {
		throw new Error("Use either a release type or --version, not both");
	}
	if (!parsed.release && !parsed.version) {
		throw new Error("Missing release type (patch|minor|major) or --version");
	}
	if (parsed.version && !VERSION_PATTERN.test(parsed.version)) {
		throw new Error(`Not a semantic version: ${parsed.version}`);
	}
	if (!parsed.remote) {
		throw new Error("--remote needs a remote name");
	}

	return parsed;
}

function git(args, options = {}) {
	return execFileSync("git", args, {
		encoding: "utf8",
		stdio: ["ignore", "pipe", "pipe"],
		...options,
	}).trim();
}

function gitSucceeds(args) {
	try {
		execFileSync("git", args, { stdio: "ignore" });
		return true;
	} catch {
		return false;
	}
}

/** The branch releases are cut from: the remote's HEAD when git knows it, else main. */
function resolveDefaultBranch(remote) {
	try {
		const ref = git(["symbolic-ref", "--short", `refs/remotes/${remote}/HEAD`]);
		const name = ref.startsWith(`${remote}/`) ? ref.slice(remote.length + 1) : ref;
		if (name) return name;
	} catch {
		// `git remote set-head` was never run here; fall through.
	}
	return "main";
}

function nextVersion(current, release) {
	const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(current);
	if (!match) {
		throw new Error(`package.json version is not x.y.z: ${current}`);
	}
	const prerelease = /-/.test(current);
	let [major, minor, patch] = match.slice(1, 4).map(Number);
	if (release === "major") {
		major += 1;
		minor = 0;
		patch = 0;
	} else if (release === "minor") {
		minor += 1;
		patch = 0;
	} else if (!prerelease) {
		// A prerelease patch-bumps to its own release version, like semver does:
		// 2.1.0-beta.1 -> 2.1.0, not 2.1.1.
		patch += 1;
	}
	return `${major}.${minor}.${patch}`;
}

function escapeRegExp(value) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Rewrites one `"version": "<old>"` in place so the rest of the file keeps its formatting. */
function replaceFirstVersion(text, from, current, next) {
	const pattern = new RegExp(`("version":\\s*)"${escapeRegExp(current)}"`);
	const tail = text.slice(from);
	if (!pattern.test(tail)) {
		throw new Error(`Could not find "version": "${current}" to rewrite`);
	}
	return text.slice(0, from) + tail.replace(pattern, `$1"${next}"`);
}

function writeManifestVersion(file, current, next) {
	const text = fs.readFileSync(file, "utf8");
	const updated = replaceFirstVersion(text, 0, current, next);
	if (JSON.parse(updated).version !== next) {
		throw new Error(`Rewriting ${path.basename(file)} did not set the top-level version`);
	}
	fs.writeFileSync(file, updated);
}

/**
 * npm records the project version twice: at the root and under packages[""].
 * Every other `"version"` in the lockfile belongs to a dependency and must not move.
 */
function writeLockVersion(file, current, next) {
	const text = fs.readFileSync(file, "utf8");
	if (!text.includes('"packages"')) {
		throw new Error("package-lock.json has no packages section");
	}
	let updated = replaceFirstVersion(text, 0, current, next);
	updated = replaceFirstVersion(updated, updated.indexOf('"packages"'), current, next);

	const lock = JSON.parse(updated);
	if (lock.version !== next || lock.packages?.[""]?.version !== next) {
		throw new Error("Rewriting package-lock.json did not set both version fields");
	}
	fs.writeFileSync(file, updated);
}

function main() {
	const options = parseArgs(process.argv.slice(2));

	if (!gitSucceeds(["rev-parse", "--is-inside-work-tree"])) {
		throw new Error("Not a git working tree");
	}

	const root = git(["rev-parse", "--show-toplevel"]);
	const manifestPath = path.join(root, "package.json");
	const lockPath = path.join(root, "package-lock.json");
	const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
	const current = manifest.version;
	const next = options.version || nextVersion(current, options.release);
	const tag = `v${next}`;

	if (next === current) {
		throw new Error(`package.json is already at ${current}`);
	}

	// Everything below is a refusal, checked before a single file is touched: a
	// half-applied release is much harder to undo than one that never started.
	const status = git(["status", "--porcelain"]);
	if (status) {
		throw new Error(`The working tree is not clean. Commit or stash first:\n${status}`);
	}

	const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
	const expected = options.branch || resolveDefaultBranch(options.remote);
	if (branch !== expected) {
		throw new Error(
			`Releases are cut from ${expected}, not ${branch}. Pass --branch ${branch} if that is really what you want.`,
		);
	}

	if (gitSucceeds(["rev-parse", "-q", "--verify", `refs/tags/${tag}`])) {
		throw new Error(`Tag ${tag} already exists locally`);
	}
	if (git(["ls-remote", "--tags", options.remote, tag])) {
		throw new Error(`Tag ${tag} already exists on ${options.remote}`);
	}

	console.log(`[release] ${current} -> ${next} on ${branch} (${options.remote})`);

	if (options.dryRun) {
		console.log("[release] --dry-run: nothing was changed.");
		return;
	}

	writeManifestVersion(manifestPath, current, next);
	writeLockVersion(lockPath, current, next);

	// From here on the commit, the tag and the push are one unit. If the push
	// fails (no network, no permission) the commit and tag stay put, so the
	// retry is just the two push commands printed below.
	const run = (args) => execFileSync("git", args, { cwd: root, stdio: "inherit" });
	run(["add", "--", "package.json", "package-lock.json"]);
	run(["commit", "-m", `chore(release): ${tag}`]);
	run(["tag", "-a", tag, "-m", tag]);

	try {
		run(["push", options.remote, branch]);
		run(["push", options.remote, tag]);
	} catch (error) {
		console.error(
			`[release] The commit and tag ${tag} exist locally but were not pushed.\n` +
				`[release] Retry with:\n` +
				`[release]   git push ${options.remote} ${branch}\n` +
				`[release]   git push ${options.remote} ${tag}`,
		);
		throw error;
	}

	console.log(`[release] Pushed ${tag}. GitHub Actions builds and publishes the release.`);
}

try {
	main();
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error));
	printUsage();
	process.exit(1);
}
