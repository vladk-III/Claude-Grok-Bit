// CI sets ANDROID_VERSION_CODE so each APK build can install over the previous one.
const { ios } = require("../shared/src/google-client.json");

module.exports = ({ config }) => ({
  ...config,
  // Google's sign-in on iPhone comes back through the client ID, backwards.
  ...(ios && { scheme: [config.scheme, ios.split(".").reverse().join(".")] }),
  android: {
    ...config.android,
    versionCode: Number(process.env.ANDROID_VERSION_CODE || 1),
  },
});
