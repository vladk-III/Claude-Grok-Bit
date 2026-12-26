// What a home-screen widget shows and does is worked out by shared/src/apps/widget.ts.
// This bundles it for the widgets themselves, which run it without the app: a file for
// Android, a Swift text for iOS.
const fs = require("fs");
const path = require("path");
const { withDangerousMod } = require("expo/config-plugins");

const MODULE = path.join(__dirname, "../modules/home-widgets");
const ENTRY = path.join(__dirname, "../../shared/src/apps/widgetEngine.ts");

function bundle() {
  const { outputFiles } = require("esbuild").buildSync({ entryPoints: [ENTRY], bundle: true, minify: true, write: false, format: "iife", target: "es2020", charset: "ascii" });
  return outputFiles[0].text;
}

function writeEngine() {
  const js = bundle();
  const assets = path.join(MODULE, "android/src/main/assets");
  fs.mkdirSync(assets, { recursive: true });
  fs.writeFileSync(path.join(assets, "crewbit-widget.js"), js);
  fs.writeFileSync(path.join(MODULE, "ios-widget/WidgetEngineCode.swift"), `// Made by mobile/plugins/with-widget-engine.js from shared/src/apps/widgetEngine.ts.\nlet widgetEngineCode = ###"""\n${js.trimEnd()}\n"""###\n`);
}

module.exports = function withWidgetEngine(config) {
  // For iOS, with-ios-widget.js does it, as it copies the file on.
  return withDangerousMod(config, ["android", (cfg) => (writeEngine(), cfg)]);
};
module.exports.writeEngine = writeEngine;
