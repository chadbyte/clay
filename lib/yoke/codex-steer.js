var skillDiscovery = require("./skill-discovery");

function encodeTurnInput(message, queryOpts) {
  var input = typeof message === "string" ? [{ type: "text", text: message }] : message;

  // Both app-server turn methods use the same UserInput schema, including native skill references.
  var availableSkills = queryOpts.skipSkills ? [] : skillDiscovery.discoverSkills(queryOpts.cwd, queryOpts.skillOptions || { env: queryOpts.env });
  var skillItems = [];
  var injected = {};
  for (var i = 0; i < input.length; i++) {
    if (input[i].type !== "text" || !input[i].text) continue;
    var references = skillDiscovery.findSkillReferences(input[i].text, availableSkills);
    for (var j = 0; j < references.length; j++) {
      var skill = references[j];
      if (injected[skill.name]) continue;
      injected[skill.name] = true;
      skillItems.push({ type: "skill", name: skill.name, path: skill.path });
    }
  }
  if (!skillItems.length) return input;
  console.log("[yoke/codex] injecting shared skills:", skillItems.map(function(skill) { return skill.name; }).join(", "));
  return input.concat(skillItems);
}

async function sendSteer(server, threadId, turnId, input) {
  var result;
  try {
    result = await server.send("turn/steer", { threadId: threadId, expectedTurnId: turnId, input: input }, 5000);
  } catch (error) {
    // Codex uses Invalid Request for stale and inactive turns. Method Not Found
    // and Invalid Params also establish rejection before accepting any input.
    if (error && (error.code === -32600 || error.code === -32601 || error.code === -32602)) return false;
    throw error;
  }
  if (!result || result.turnId !== turnId) {
    throw new Error("Codex did not confirm that the message was accepted for the expected turn.");
  }
  return true;
}

module.exports = { encodeTurnInput: encodeTurnInput, sendSteer: sendSteer };
