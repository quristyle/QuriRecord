import { afterEach, describe, expect, it, vi } from "vitest";
import { WebcamMlToonPass } from "./webcamMlToonPass";

type Api = Partial<{
	prepareWebcamCartoonSession: () => Promise<{
		success: boolean;
		provider?: "webgpu" | "cpu";
		error?: string;
	}>;
}>;

function withElectronApi(api: Api | undefined) {
	vi.stubGlobal("window", api === undefined ? {} : { electronAPI: api });
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("WebcamMlToonPass.create", () => {
	it("says why it cannot run outside the desktop app", async () => {
		withElectronApi(undefined);
		const { pass, error } = await WebcamMlToonPass.create();
		expect(pass).toBeNull();
		expect(error).toMatch(/desktop app/);
	});

	it("passes on the reason a present model still could not load", async () => {
		withElectronApi({
			prepareWebcamCartoonSession: async () => ({
				success: false,
				error: "The cartoon model is incomplete.",
			}),
		});
		const { pass, error } = await WebcamMlToonPass.create();
		expect(pass).toBeNull();
		expect(error).toBe("The cartoon model is incomplete.");
	});

	it("reports a throwing session rather than pretending it worked", async () => {
		withElectronApi({
			prepareWebcamCartoonSession: async () => {
				throw new Error("no execution provider");
			},
		});
		const { pass, error } = await WebcamMlToonPass.create();
		expect(pass).toBeNull();
		expect(error).toBe("no execution provider");
	});

	it("hands back a pass once the session is ready", async () => {
		withElectronApi({
			prepareWebcamCartoonSession: async () => ({ success: true, provider: "webgpu" }),
		});
		const { pass } = await WebcamMlToonPass.create();
		expect(pass).not.toBeNull();
		// Nothing has come back from the model yet, so there is no frame to draw.
		expect(pass?.frame).toBeNull();
		pass?.destroy();
	});
});
