// Android's app storage holds 6 MB unless told otherwise; tasks, notes and chats of years need more.
const { withGradleProperties } = require("expo/config-plugins");

module.exports = function withRoom(config) {
  return withGradleProperties(config, (cfg) => {
    cfg.modResults = [...cfg.modResults.filter((p) => p.key !== "AsyncStorage_db_size_in_MB"), { type: "property", key: "AsyncStorage_db_size_in_MB", value: "100" }];
    return cfg;
  });
};
