// Capture the account at submission, including for messages recorded asynchronously.
function messageSender(ws) {
  var user = ws && ws._clayUser;
  if (!user || !user.id) return {};
  return { from: user.id, fromName: user.displayName || user.username || "" };
}

module.exports = messageSender;
