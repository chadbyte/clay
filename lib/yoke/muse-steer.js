var inputParts = require("./muse-input").inputParts;

// These MSP errors report rejection or that the host never admitted the command.
var refusalKinds = new Set([
  "commandRejected", "invalidRequest", "invalidParams", "methodNotFound",
  "inputTooLarge", "sessionNotFound", "sessionNotLoaded", "overloaded", "backpressured"
]);

async function send(runtime, sessionId, turnId, text) {
  var connection = runtime.connection;
  var commandId = connection.mintCommandId();
  var result;
  try {
    result = await runtime.waitRequest(connection.command("turn/steer", {
      sessionId: sessionId,
      expectedTurnId: turnId,
      input: inputParts(text)
    }, { commandId: commandId, maxAttempts: 1 }), 5000);
  } catch (error) {
    if (error && error.name === "MspError" && refusalKinds.has(error.kind)) return false;
    throw error;
  }
  if (!result || result.status !== "accepted" || result.commandId !== commandId || result.turnId !== turnId) {
    throw new Error("Muse Code did not confirm that the message was accepted for the expected turn.");
  }
  return true;
}

module.exports = { send: send };
