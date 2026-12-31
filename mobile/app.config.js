// CI sets ANDROID_VERSION_CODE so each APK build can install over the previous one.
const { ios } = require("../shared/src/google-client.json");

// CREWBIT_STORE=play: the version for Google Play, which asks for less (docs/google-play.md).
const play = process.env.CREWBIT_STORE === "play";
const NOT_FOR_PLAY = ["READ_SMS", "READ_CONTACTS", "USE_EXACT_ALARM", "REQUEST_IGNORE_BATTERY_OPTIMIZATIONS"].map((p) => `android.permission.${p}`);

module.exports = ({ config }) => ({
  ...config,
  // Google's sign-in on iPhone comes back through the client ID, backwards.
  ...(ios && { scheme: [config.scheme, ios.split(".").reverse().join(".")] }),
  android: {
    ...config.android,
    // Can never change once the app is on Google Play.
    package: process.env.CREWBIT_PACKAGE || config.android.package,
    versionCode: Number(process.env.ANDROID_VERSION_CODE || 1),
    ...(play && {
      permissions: config.android.permissions.filter((p) => !NOT_FOR_PLAY.includes(p)),
      blockedPermissions: [...config.android.blockedPermissions, ...NOT_FOR_PLAY],
    }),
  },
  plugins: [...config.plugins, ...(play ? ["./plugins/with-asked-alarms"] : [])],
});
