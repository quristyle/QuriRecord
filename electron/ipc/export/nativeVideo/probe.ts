import { spawn } from "node:child_process";
import { type NativeVideoStreamStatsProbe } from "./types";
import { validateNativeVideoStreamStats } from "./validation";

// Keep the tail of FFmpeg's diagnostics so a failure can say why, without
// letting a chatty decoder grow the buffer without bound.
const STDERR_TAIL_LIMIT = 8_192;

// No `key=value` pair FFmpeg writes to -progress comes close to this. Anything
// longer is not a progress line, so it is dropped instead of buffered.
const MAX_PENDING_LINE_LENGTH = 4_096;

type ProgressScan = {
	frameCount: number | null;
	outTimeUs: number | null;
	outTimeClockSec: number | null;
};

function parseProgressNumber(value: string) {
	// FFmpeg writes "N/A" before the first frame is decoded.
	if (!value || value === "N/A") return null;
	const parsed = Number(value);
	return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

// "HH:MM:SS.ffffff". Only a fallback: some builds report out_time_us as N/A.
function parseProgressClock(value: string) {
	const match = /^(\d+):([0-5]\d):([0-5]\d(?:\.\d+)?)$/.exec(value);
	if (!match) return null;
	const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
	return Number.isFinite(seconds) ? seconds : null;
}

// -progress repeats the whole block for the life of the scan, so the last
// parseable value of each key is the final one.
function applyProgressLine(line: string, scan: ProgressScan) {
	const separator = line.indexOf("=");
	if (separator === -1) return;
	const key = line.slice(0, separator).trim();
	const value = line.slice(separator + 1).trim();
	if (key === "frame") {
		const frames = parseProgressNumber(value);
		if (frames !== null) scan.frameCount = Math.round(frames);
	} else if (key === "out_time_us") {
		const micros = parseProgressNumber(value);
		if (micros !== null) scan.outTimeUs = micros;
	} else if (key === "out_time") {
		const seconds = parseProgressClock(value);
		if (seconds !== null) scan.outTimeClockSec = seconds;
	}
}

function describeFailure(summary: string, stderrTail: string) {
	const detail = stderrTail.trim();
	return new Error(detail ? `${summary}: ${detail}` : summary);
}

function runNativeVideoFrameScan(
	ffmpegPath: string,
	args: string[],
	options: { signal?: AbortSignal; timeout: number },
): Promise<ProgressScan> {
	return new Promise<ProgressScan>((resolve, reject) => {
		const scan: ProgressScan = { frameCount: null, outTimeUs: null, outTimeClockSec: null };
		let stderrTail = "";
		let pending = "";
		let settled = false;
		let timedOut = false;

		const child = spawn(ffmpegPath, args, {
			stdio: ["ignore", "pipe", "pipe"],
			windowsHide: true,
		});
		const timer = setTimeout(() => {
			timedOut = true;
			child.kill("SIGKILL");
		}, options.timeout);
		const onAbort = () => child.kill("SIGKILL");
		options.signal?.addEventListener("abort", onAbort, { once: true });

		const settle = (error: Error | null, value?: ProgressScan) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			options.signal?.removeEventListener("abort", onAbort);
			if (error) reject(error);
			else resolve(value as ProgressScan);
		};

		// -progress writes a block every stats period for the whole scan. A long
		// export would overflow a fixed output buffer, so consume it as it
		// arrives and retain only the latest counters.
		child.stdout.setEncoding("utf8");
		child.stdout.on("data", (chunk: string) => {
			pending += chunk;
			let newline = pending.indexOf("\n");
			while (newline !== -1) {
				applyProgressLine(pending.slice(0, newline).replace(/\r$/, ""), scan);
				pending = pending.slice(newline + 1);
				newline = pending.indexOf("\n");
			}
			if (pending.length > MAX_PENDING_LINE_LENGTH) pending = "";
		});
		child.stderr.setEncoding("utf8");
		child.stderr.on("data", (chunk: string) => {
			stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL_LIMIT);
		});
		child.on("error", (error: Error) => settle(error));
		child.on("close", (code, signal) => {
			if (pending) applyProgressLine(pending.replace(/\r$/, ""), scan);
			if (options.signal?.aborted) {
				const reason: unknown = options.signal.reason;
				settle(
					reason instanceof Error
						? reason
						: new Error("Native video stream scan was cancelled"),
				);
				return;
			}
			if (timedOut) {
				settle(new Error(`Native video stream scan timed out after ${options.timeout}ms`));
				return;
			}
			// FFmpeg reports a damaged or unreadable file by exiting non-zero after
			// writing to stderr, where FFprobe used to return JSON full of nulls.
			// Never fall through to the counters here: a scan that died at frame 0
			// must not be reported as a file that genuinely holds zero frames.
			if (signal) {
				settle(
					describeFailure(
						`FFmpeg could not scan the native video stream (terminated by ${signal})`,
						stderrTail,
					),
				);
				return;
			}
			if (code !== 0) {
				// Windows surfaces a crash as a large unsigned status. Show the hex
				// form too so an NTSTATUS stays recognizable in a report.
				const status =
					code !== null && code > 255 ? `${code} (0x${code.toString(16)})` : `${code}`;
				settle(
					describeFailure(
						`FFmpeg could not scan the native video stream (exit status ${status})`,
						stderrTail,
					),
				);
				return;
			}
			if (
				scan.frameCount === null ||
				(scan.outTimeUs === null && scan.outTimeClockSec === null)
			) {
				settle(
					describeFailure(
						"Unable to read native video stream stats from FFmpeg progress output",
						stderrTail,
					),
				);
				return;
			}
			settle(null, scan);
		});
	});
}

export async function probeNativeVideoStreamStats(
	ffmpegPath: string,
	inputPath: string,
	expected?: {
		durationSec: number;
		targetFrames: number;
		parallelDecode?: boolean;
		signal?: AbortSignal;
	},
): Promise<NativeVideoStreamStatsProbe> {
	// Counting frames scans the completed video. Allow real-time decoding at
	// half speed (or 15 fps for high-frame-rate video), plus startup overhead.
	const duration = Number.isFinite(expected?.durationSec)
		? Math.max(0, expected!.durationSec)
		: 0;
	const frames = Number.isFinite(expected?.targetFrames)
		? Math.max(0, expected!.targetFrames)
		: 0;
	const timeout = Math.min(
		2_147_483_647,
		Math.max(120_000, Math.ceil(Math.max(duration, frames / 30) * 2000) + 30_000),
	);
	const scan = await runNativeVideoFrameScan(
		ffmpegPath,
		[
			"-v",
			"error",
			"-nostdin",
			// FFmpeg otherwise defaults to a single decoder thread. Keep the full
			// decoded-frame scan, including for MP4 files with a declared frame count.
			...(expected?.parallelDecode ? ["-threads", "0"] : []),
			"-i",
			inputPath,
			"-map",
			"0:v:0",
			// Decode every frame and discard it: the counters, not the output, are
			// the result. This replaces `ffprobe -count_frames` so the 79 MB FFprobe
			// executable does not have to ship alongside FFmpeg.
			"-f",
			"null",
			"-progress",
			"pipe:1",
			"-",
		],
		{ signal: expected?.signal, timeout },
	);

	return {
		frameCount: scan.frameCount,
		// Decoded presentation duration, NOT the container stream duration that
		// `ffprobe -show_entries stream=duration` reported. The two differ by
		// roughly one frame interval (~16 ms at 60 fps, ~33 ms at 30 fps) because
		// this is the PTS of the last decoded frame rather than the end of the
		// container's stream. That is only safe because
		// `validateNativeVideoStreamStats` tolerates at least 500 ms
		// (`min(2, max(0.5, expected * 0.02))`). Anyone tightening that tolerance
		// below one frame interval must revisit this value first.
		durationSec: scan.outTimeUs !== null ? scan.outTimeUs / 1_000_000 : scan.outTimeClockSec,
		// FFmpeg's progress stream does not report a frame rate, and nothing reads
		// this field off a stream-stats probe. Deriving one from frames/duration
		// would invent a value that is not the container's declared rate.
		frameRate: null,
	};
}

export async function validateNativeVideoOutputFile(
	ffmpegPath: string,
	videoPath: string,
	expected: {
		durationSec: number;
		targetFrames: number;
		parallelDecode?: boolean;
		signal?: AbortSignal;
	},
) {
	const stats = await probeNativeVideoStreamStats(ffmpegPath, videoPath, expected);
	const issues = validateNativeVideoStreamStats(stats, expected);
	if (issues.length > 0) {
		throw new Error(`Native video output is invalid: ${issues.join("; ")}`);
	}
}
