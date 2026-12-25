import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock("node:child_process", () => ({ spawn: state.spawn }));

import { probeNativeVideoStreamStats, validateNativeVideoOutputFile } from "./probe";

type FakeChild = EventEmitter & {
	stdout: PassThrough;
	stderr: PassThrough;
	kill: ReturnType<typeof vi.fn>;
};

function createChild(): FakeChild {
	const child = new EventEmitter() as FakeChild;
	child.stdout = new PassThrough();
	child.stderr = new PassThrough();
	child.kill = vi.fn(() => {
		child.emit("close", null, "SIGKILL");
		return true;
	});
	return child;
}

/** One -progress block, as FFmpeg repeats it for the life of the scan. */
function progressBlock(frames: number, outTimeUs: number, end = false) {
	return [
		`frame=${frames}`,
		"fps=120.0",
		"bitrate=N/A",
		`out_time_us=${outTimeUs}`,
		`out_time=${new Date(outTimeUs / 1000).toISOString().slice(11, 23)}000`,
		`progress=${end ? "end" : "continue"}`,
		"",
	].join("\n");
}

/** Resolve the scan the way a healthy FFmpeg run does. */
function completeChild(child: FakeChild, frames = 18000, outTimeUs = 600_000_000) {
	child.stdout.write(progressBlock(0, 0));
	child.stdout.write(progressBlock(frames, outTimeUs, true));
	child.stdout.end();
	child.stderr.end();
	child.emit("close", 0, null);
}

/** Let the stdout "data" listeners drain before the close handler runs. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
	state.spawn.mockReset().mockImplementation(() => {
		const child = createChild();
		void flush().then(() => completeChild(child));
		return child;
	});
});
afterEach(() => {
	vi.useRealTimers();
});

it("reads the final frame count and decoded duration from the progress stream", async () => {
	state.spawn.mockImplementation(() => {
		const child = createChild();
		void flush().then(() => completeChild(child, 190, 4_666_667));
		return child;
	});
	await expect(probeNativeVideoStreamStats("ffmpeg", "/clip.mp4")).resolves.toEqual({
		frameCount: 190,
		durationSec: 4.666667,
		frameRate: null,
	});
	expect(state.spawn.mock.calls[0][1]).toEqual(
		expect.arrayContaining(["-map", "0:v:0", "-f", "null", "-progress", "pipe:1"]),
	);
});

it("allows a valid long export scan to complete after the old 120 second deadline", async () => {
	vi.useFakeTimers();
	state.spawn.mockImplementation(() => {
		const child = createChild();
		setTimeout(() => completeChild(child), 240_000);
		return child;
	});
	const validation = expect(
		validateNativeVideoOutputFile("ffmpeg", "/completed.mp4", {
			durationSec: 600,
			targetFrames: 18000,
		}),
	).resolves.toBeUndefined();
	await vi.advanceTimersByTimeAsync(240_000);
	await validation;
});

it("budgets high-frame-rate scans by frame workload and keeps a bounded short-scan floor", async () => {
	const timeouts: number[] = [];
	const originalSetTimeout = globalThis.setTimeout;
	const spy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((
		handler: () => void,
		delay?: number,
	) => {
		timeouts.push(delay as number);
		return originalSetTimeout(handler, delay);
	}) as typeof setTimeout);

	await probeNativeVideoStreamStats("ffmpeg", "/short.mp4");
	await probeNativeVideoStreamStats("ffmpeg", "/60fps.mp4", {
		durationSec: 600,
		targetFrames: 36000,
	});
	await probeNativeVideoStreamStats("ffmpeg", "/huge.mp4", {
		durationSec: Number.MAX_VALUE,
		targetFrames: Number.MAX_VALUE,
	});
	spy.mockRestore();

	expect(timeouts[0]).toBe(120_000);
	expect(timeouts[1]).toBeGreaterThan(600_000);
	expect(timeouts[2]).toBe(2_147_483_647);
});

it("still rejects incomplete frame counts after a scan completes", async () => {
	state.spawn.mockImplementation(() => {
		const child = createChild();
		void flush().then(() => completeChild(child, 50, 600_000_000));
		return child;
	});
	await expect(
		validateNativeVideoOutputFile("ffmpeg", "/broken.mp4", {
			durationSec: 600,
			targetFrames: 18000,
		}),
	).rejects.toThrow("video frames 50");
});

it("requests parallel decoding for a Metal scan", async () => {
	await validateNativeVideoOutputFile("ffmpeg", "/metal.mp4", {
		durationSec: 600,
		targetFrames: 18000,
		parallelDecode: true,
	});
	expect(state.spawn.mock.calls[0][1]).toEqual(expect.arrayContaining(["-threads", "0"]));
});

it("reports a non-zero exit as a failure rather than a zero-frame result", async () => {
	state.spawn.mockImplementation(() => {
		const child = createChild();
		void flush().then(() => {
			// FFmpeg emits the first block before it notices the damaged input.
			child.stdout.write(progressBlock(0, 0));
			child.stderr.write("moov atom not found\n");
			child.stdout.end();
			child.stderr.end();
			child.emit("close", 183, null);
		});
		return child;
	});
	const scan = probeNativeVideoStreamStats("ffmpeg", "/damaged.mp4");
	await expect(scan).rejects.toThrow("exit status 183");
	await expect(scan).rejects.toThrow("moov atom not found");
});

it("fails loudly when a clean exit produced no progress counters", async () => {
	state.spawn.mockImplementation(() => {
		const child = createChild();
		void flush().then(() => {
			child.stdout.end();
			child.stderr.end();
			child.emit("close", 0, null);
		});
		return child;
	});
	await expect(probeNativeVideoStreamStats("ffmpeg", "/silent.mp4")).rejects.toThrow(
		"Unable to read native video stream stats from FFmpeg progress output",
	);
});

it("surfaces a spawn failure", async () => {
	state.spawn.mockImplementation(() => {
		const child = createChild();
		void flush().then(() => child.emit("error", new Error("spawn ENOENT")));
		return child;
	});
	await expect(probeNativeVideoStreamStats("ffmpeg", "/clip.mp4")).rejects.toThrow(
		"spawn ENOENT",
	);
});

it("propagates cancellation through the full decoded frame scan", async () => {
	const controller = new AbortController();
	let child: FakeChild | undefined;
	state.spawn.mockImplementation(() => {
		child = createChild();
		return child;
	});
	const scan = validateNativeVideoOutputFile("ffmpeg", "/completed.mp4", {
		durationSec: 600,
		targetFrames: 18000,
		signal: controller.signal,
	});
	await flush();
	controller.abort(new Error("scan cancelled"));
	await expect(scan).rejects.toThrow("scan cancelled");
	expect(child?.kill).toHaveBeenCalled();
});

it("kills the scan and reports a timeout once the deadline passes", async () => {
	vi.useFakeTimers();
	state.spawn.mockImplementation(() => createChild());
	const scan = probeNativeVideoStreamStats("ffmpeg", "/stalled.mp4");
	const assertion = expect(scan).rejects.toThrow("timed out after 120000ms");
	await vi.advanceTimersByTimeAsync(120_000);
	await assertion;
});

it("does not buffer the whole progress stream for a long scan", async () => {
	let written = 0;
	state.spawn.mockImplementation(() => {
		const child = createChild();
		void flush().then(async () => {
			for (let i = 1; i <= 2000; i += 1) {
				const block = progressBlock(i * 30, i * 1_000_000);
				written += block.length;
				child.stdout.write(block);
			}
			child.stdout.write(progressBlock(60_000, 2_000_000_000, true));
			child.stdout.end();
			child.stderr.end();
			child.emit("close", 0, null);
		});
		return child;
	});
	const stats = await probeNativeVideoStreamStats("ffmpeg", "/long.mp4", {
		durationSec: 2000,
		targetFrames: 60_000,
	});
	// Far past the 2 MiB execFile buffer the FFprobe call used to rely on.
	expect(written).toBeGreaterThan(100_000);
	expect(stats).toEqual({ frameCount: 60_000, durationSec: 2000, frameRate: null });
});
