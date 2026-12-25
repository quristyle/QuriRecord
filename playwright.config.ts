import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

const port = Number(process.env.QURIRECORD_UI_PORT ?? "5179");
if (!Number.isInteger(port) || port < 1 || port > 65535)
	throw new Error("QURIRECORD_UI_PORT must be an integer between 1 and 65535.");
const baseURL = `http://127.0.0.1:${port}`;

// A failed port claim must never clean up another run's live Vite cache.
const cacheRoot = mkdtempSync(join(import.meta.dirname, "node_modules", ".vite-ui-"));
process.once("exit", () => rmSync(cacheRoot, { recursive: true, force: true, maxRetries: 3 }));

function rendererServer(serverPort: number) {
	return {
		env: {
			NODE_ENV: "development",
			QURIRECORD_RENDERER_ONLY: "1",
			QURIRECORD_UI_TEST_RUN: "1",
			QURIRECORD_VITE_CACHE_DIR: join(cacheRoot, String(serverPort)),
		},
		command: `npx vite --host 127.0.0.1 --port ${serverPort} --strictPort`,
		url: `http://127.0.0.1:${serverPort}`,
		reuseExistingServer: false,
	};
}

export default defineConfig({
	testDir: "./tests/ui",
	outputDir: `test-results-ui-${port}`,
	timeout: 30000,
	use: {
		baseURL,
		viewport: { width: 1440, height: 1000 },
		trace: "retain-on-failure",
	},
	// The app is local-only, so one development renderer serves every spec.
	// Nothing starts Electron.
	webServer: [rendererServer(port)],
});
