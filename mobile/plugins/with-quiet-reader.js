// The library that reads text in pictures (and codes) works on the phone, but would report to
// Google how often it is used. Without this part in the app, it has no way to send anything.
const { withAndroidManifest } = require("expo/config-plugins");

module.exports = (config) =>
  withAndroidManifest(config, (cfg) => {
    const { manifest } = cfg.modResults;
    manifest.$["xmlns:tools"] = "http://schemas.android.com/tools";
    const app = manifest.application[0];
    const name = "com.google.android.datatransport.runtime.backends.TransportBackendDiscovery";
    app.service = [...(app.service ?? []).filter((s) => s.$["android:name"] !== name), { $: { "android:name": name, "tools:node": "remove" } }];
    return cfg;
  });
