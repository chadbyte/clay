var net = require("node:net");

// Only advertise an address the configured listener and certificate can serve.
function setupAddress(config) {
  var host = config.host || "0.0.0.0";
  if (host === "0.0.0.0") host = "127.0.0.1";
  if (host === "::") host = config.builtinCert ? "127.0.0.1" : "::1";
  if (config.builtinCert) {
    if (host !== "127.0.0.1") return null;
    host = "127-0-0-1.d.clay.studio";
  } else if (host === "::1") {
    host = "[::1]";
  } else if (host !== "localhost" && !(net.isIPv4(host) && host.startsWith("127."))) {
    return null;
  }
  return (config.tls ? "https://" : "http://") + host + ":" + config.port;
}

function setupMessage(config) {
  var url = setupAddress(config);
  if (url) return "Local setup: " + url + " (set an account PIN before remote access)";
  return "For local setup, run npx clay-server --shutdown, then npx clay-server --host 127.0.0.1 on the server. " +
    "Set an account PIN, shut down again and start with your original --host.";
}

module.exports = { setupAddress: setupAddress, setupMessage: setupMessage };
