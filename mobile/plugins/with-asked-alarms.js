// For Google Play: ring at the exact minute only once the user allows "Alarms & reminders" in the
// phone's settings. Until then Android may ring a few minutes late.
const { withAndroidManifest } = require("expo/config-plugins");

const NAME = "android.permission.SCHEDULE_EXACT_ALARM";
module.exports = (config) =>
  withAndroidManifest(config, (cfg) => {
    const { manifest } = cfg.modResults;
    manifest.$["xmlns:tools"] = "http://schemas.android.com/tools";
    manifest["uses-permission"] = [
      ...(manifest["uses-permission"] ?? []).filter((p) => p.$["android:name"] !== NAME),
      { $: { "android:name": NAME, "tools:remove": "android:maxSdkVersion" } },
    ];
    return cfg;
  });
