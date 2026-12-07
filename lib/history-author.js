// Prompts recorded without a sender (terminal transcripts, older records)
// belong to the session owner. Left blank, each viewer sees them as their own.
function stamp(entry, session, users) {
  if (!entry || entry.type !== "user_message" || entry.from || !session || !session.ownerId) return entry;
  var owner = users.findUserById(session.ownerId);
  return Object.assign({}, entry, { from: session.ownerId, fromName: owner ? owner.displayName || owner.username || "" : "" });
}

module.exports = { stamp: stamp };
