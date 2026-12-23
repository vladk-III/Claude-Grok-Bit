import { registerRootComponent } from "expo";
import { AppRegistry } from "react-native";
import App from "./App";
import { AGENT_TASK } from "./modules/background-agents";
import { backgroundTask, runsInBackground } from "./src/background";

if (runsInBackground) AppRegistry.registerHeadlessTask(AGENT_TASK, () => backgroundTask);
registerRootComponent(App);
