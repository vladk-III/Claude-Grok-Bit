// CI sets ANDROID_VERSION_CODE so each APK build can install over the previous one.
module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    versionCode: Number(process.env.ANDROID_VERSION_CODE || 1),
  },
});
