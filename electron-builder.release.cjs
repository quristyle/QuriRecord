const { readFileSync } = require("node:fs");
const path = require("node:path");
const JSON5 = require("json5");

module.exports = function releaseConfiguration() {
	const base = JSON5.parse(readFileSync(path.join(__dirname, "electron-builder.json5"), "utf8"));
	const profile = process.env.QURIRECORD_RELEASE_PROFILE || "agpl";
	if (profile !== "agpl" && profile !== "official") {
		throw new Error(`Unknown QuriRecord release profile: ${profile}`);
	}
	const config = {
		...base,
		publish: [
			{
				provider: "github",
				owner: "webadderallorg",
				repo: "QuriRecord",
				tagNamePrefix: "v",
				publishAutoUpdate: true,
			},
		],
	};
	if (profile === "official") {
		config.dmg = { ...base.dmg, license: null };
		config.nsis = { ...base.nsis, license: "build/qurirecord-official-license.txt" };
	}
	return config;
};
