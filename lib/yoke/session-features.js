// A runtime flag describes the adapter, not permission to act on a session.
// Never probe an agent or start a query to build a model_info response.
function features(vendor, capabilities, handle) {
  var caps = capabilities || {};
  var steering = false;
  if (handle && typeof handle.getSteerTarget === "function" && typeof handle.steerMessage === "function") {
    try {
      var target = handle.getSteerTarget();
      steering = typeof target === "string" && !!target.trim();
    } catch (error) {}
  }
  return {
    resume: caps.sessionResume === true,
    fork: caps.fork === true,
    list: caps.sessionListing === true,
    rename: caps.sessionRename === true,
    steerCurrentTurn: steering,
    nativeGoalEvents: ["claude", "codex", "muse"].indexOf(vendor) !== -1,
    backgroundTaskEvents: vendor === "claude" || vendor === "codex",
    mcp: require("./session-tool-transport").capability(vendor).kind,
  };
}

module.exports = features;
