var path = require("path");

function homeFor(user, isolated) {
  if (!user) return null;
  if (!isolated) return user.role === "admin" ? require("os").homedir() : null;
  if (!user.linuxUser) return null;
  try {
    var info = require("./os-users").resolveOsUserInfo(user.linuxUser);
    if (info && info.user === user.linuxUser && info.home && path.isAbsolute(info.home)) return info.home;
  } catch (error) { /* A missing mapping must never select the daemon home. */ }
  return null;
}

function sharedRules(users) {
  var admin = users.findAdmin();
  return admin ? users.getClaudeUserAllowList(admin.id) || [] : [];
}

module.exports = { homeFor: homeFor, sharedRules: sharedRules };
