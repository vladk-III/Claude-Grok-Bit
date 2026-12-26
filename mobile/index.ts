import { registerRootComponent } from "expo";
import { AppRegistry } from "react-native";
import App from "./App";
import { AGENT_TASK } from "./modules/background-agents";
import { backgroundTask, runsInBackground } from "./src/background";
import { TalkWindow } from "./src/Talk";

if (runsInBackground) AppRegistry.registerHeadlessTask(AGENT_TASK, () => backgroundTask);
// The box a home-screen widget opens for talking to an agent (TalkActivity.kt).
AppRegistry.registerComponent("talk", () => TalkWindow);
registerRootComponent(App);
