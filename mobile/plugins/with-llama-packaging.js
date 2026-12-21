// Leaves llama.cpp's armv9 (SVE2/SME) CPU backends out of the APK: they abort
// on some phones (Pixel 8) and the loader never picks them (as PrivateLM does).
const { withAppBuildGradle } = require("expo/config-plugins");

const MARKER = "// crewbit: llama packaging";

module.exports = function withLlamaPackaging(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes(MARKER)) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /android\s*\{/,
        (m) => `${m}\n    ${MARKER}\n    packagingOptions {\n        jniLibs {\n            excludes += ["**/libggml-cpu-android_armv9*.so"]\n        }\n    }\n`,
      );
    }
    return cfg;
  });
};
