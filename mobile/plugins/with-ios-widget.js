// Adds the home-screen widget (modules/home-widgets/ios-widget) to the generated
// Xcode project as an app extension, and the folder it shares with the app.
const fs = require("fs");
const path = require("path");
const { withDangerousMod, withEntitlementsPlist, withXcodeProject } = require("expo/config-plugins");
const { writeEngine } = require("./with-widget-engine");

const NAME = "CrewbitWidget";
const GROUP_RIGHT = "com.apple.security.application-groups";
const MODULE = path.join(__dirname, "../modules/home-widgets");
const SOURCES = ["ios-widget/CrewbitWidget.swift", "ios-widget/HomeAppView.swift", "ios-widget/WidgetEngine.swift", "ios-widget/WidgetEngineCode.swift", "ios/WidgetFiles.swift"];

const plist = (body) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${body}
</dict>
</plist>
`;
const strings = (pairs) => pairs.map(([k, v]) => `  <key>${k}</key>\n  <string>${v}</string>`).join("\n");

function withFiles(config, group) {
  return withDangerousMod(config, [
    "ios",
    (cfg) => {
      writeEngine();
      const to = path.join(cfg.modRequest.platformProjectRoot, NAME);
      fs.mkdirSync(to, { recursive: true });
      for (const file of SOURCES) fs.copyFileSync(path.join(MODULE, file), path.join(to, path.basename(file)));
      fs.writeFileSync(path.join(to, `${NAME}.entitlements`), plist(`  <key>${GROUP_RIGHT}</key>\n  <array>\n    <string>${group}</string>\n  </array>`));
      fs.writeFileSync(
        path.join(to, "Info.plist"),
        plist(
          strings([
            ["CFBundleDevelopmentRegion", "en"],
            ["CFBundleDisplayName", cfg.name],
            ["CFBundleExecutable", "$(EXECUTABLE_NAME)"],
            ["CFBundleIdentifier", "$(PRODUCT_BUNDLE_IDENTIFIER)"],
            ["CFBundleInfoDictionaryVersion", "6.0"],
            ["CFBundleName", "$(PRODUCT_NAME)"],
            ["CFBundlePackageType", "XPC!"],
            ["CFBundleShortVersionString", cfg.version],
            ["CFBundleVersion", "1"],
          ]) + "\n  <key>NSExtension</key>\n  <dict>\n    <key>NSExtensionPointIdentifier</key>\n    <string>com.apple.widgetkit-extension</string>\n  </dict>",
        ),
      );
      return cfg;
    },
  ]);
}

function withTarget(config) {
  return withXcodeProject(config, (cfg) => {
    const project = cfg.modResults;
    if (project.pbxTargetByName(NAME)) return cfg;
    const objects = project.hash.project.objects;
    // Without these the library silently leaves out "build the widget before the app".
    objects.PBXTargetDependency ??= {};
    objects.PBXContainerItemProxy ??= {};

    const id = `${cfg.ios.bundleIdentifier}.widget`;
    const target = project.addTarget(NAME, "app_extension", NAME, id);
    const files = SOURCES.map((f) => path.basename(f));
    const group = project.addPbxGroup([...files, "Info.plist", `${NAME}.entitlements`], NAME, NAME);
    project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup);
    project.addBuildPhase(files, "PBXSourcesBuildPhase", "Sources", target.uuid);
    project.addBuildPhase([], "PBXFrameworksBuildPhase", "Frameworks", target.uuid);
    project.addBuildPhase([], "PBXResourcesBuildPhase", "Resources", target.uuid);

    const lists = objects.XCConfigurationList[target.pbxNativeTarget.buildConfigurationList].buildConfigurations;
    for (const { value } of lists) {
      Object.assign(objects.XCBuildConfiguration[value].buildSettings, {
        PRODUCT_BUNDLE_IDENTIFIER: `"${id}"`,
        PRODUCT_NAME: `"$(TARGET_NAME)"`,
        INFOPLIST_FILE: `"${NAME}/Info.plist"`,
        CODE_SIGN_ENTITLEMENTS: `"${NAME}/${NAME}.entitlements"`,
        CODE_SIGN_STYLE: "Automatic",
        GENERATE_INFOPLIST_FILE: "NO",
        IPHONEOS_DEPLOYMENT_TARGET: "17.0",
        SWIFT_VERSION: "5.0",
        SWIFT_EMIT_LOC_STRINGS: "NO",
        TARGETED_DEVICE_FAMILY: `"1,2"`,
        APPLICATION_EXTENSION_API_ONLY: "YES",
        SKIP_INSTALL: "YES",
        LD_RUNPATH_SEARCH_PATHS: `"$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks"`,
      });
    }
    return cfg;
  });
}

module.exports = function withIosWidget(config) {
  const group = `group.${config.ios.bundleIdentifier}`;
  config = withEntitlementsPlist(config, (cfg) => {
    cfg.modResults[GROUP_RIGHT] = [group];
    return cfg;
  });
  return withTarget(withFiles(config, group));
};
