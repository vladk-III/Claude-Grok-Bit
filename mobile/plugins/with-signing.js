// Signs the app with the owner's own key when CREWBIT_KEYSTORE names its file. Without one it is
// signed with the test key that everyone has: fine for trying it out, not for the store.
const { withAppBuildGradle } = require("expo/config-plugins");

const MARKER = "// crewbit: signing";
const SIGNING = `${MARKER}
        if (System.getenv("CREWBIT_KEYSTORE")) {
            owner {
                storeFile file(System.getenv("CREWBIT_KEYSTORE"))
                storePassword System.getenv("CREWBIT_KEYSTORE_PASSWORD")
                keyAlias System.getenv("CREWBIT_KEY_ALIAS") ?: "crewbit"
                keyPassword System.getenv("CREWBIT_KEY_PASSWORD") ?: System.getenv("CREWBIT_KEYSTORE_PASSWORD")
            }
        }`;

module.exports = (config) =>
  withAppBuildGradle(config, (cfg) => {
    let s = cfg.modResults.contents;
    if (!s.includes(MARKER)) {
      s = s.replace(/signingConfigs\s*\{/, (m) => `${m}\n        ${SIGNING}`);
      const release = s.lastIndexOf("signingConfig signingConfigs.debug");
      if (release < 0 || !s.includes(MARKER)) throw new Error("The generated build.gradle looks different: signing isn't set up.");
      s = s.slice(0, release) + `signingConfig System.getenv("CREWBIT_KEYSTORE") ? signingConfigs.owner : signingConfigs.debug` + s.slice(release + "signingConfig signingConfigs.debug".length);
      cfg.modResults.contents = s;
    }
    return cfg;
  });
