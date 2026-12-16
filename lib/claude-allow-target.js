var path = require("node:path");
var osUsers = require("./os-users");
var installer = require("./yoke/claude-hook-installer");

function targetFor(user, isolated) {
  if (!user) return null;
  if (!isolated) return user.role === "admin" ? { home: require("node:os").homedir() } : null;
  if (!user.linuxUser) return null;
  try {
    var info = osUsers.resolveOsUserInfo(user.linuxUser);
    if (info && info.user === user.linuxUser && info.home && path.isAbsolute(info.home) &&
        Number.isSafeInteger(info.uid) && info.uid > 0 && Number.isSafeInteger(info.gid) && info.gid >= 0) return info;
  } catch (error) { /* Never substitute the daemon home for a missing mapping. */ }
  return null;
}

function installHere(home, extra, notifyUrl) {
  var hook = notifyUrl ? installer.installNotificationHook({ homeDirs: [home], notifyUrl: notifyUrl }) : null;
  var rules = installer.installAllowList({
    homeDirs: [home], patterns: installer.CLAY_MANAGED_ALLOW.concat(extra),
  });
  return {
    hooks: hook ? hook.installed.length : 0,
    rules: rules.installed.length,
    errors: rules.errors.length + (hook ? hook.errors.length : 0),
    effective: !rules.skipped && !rules.errors.length,
  };
}

// Run both the read and the write with the mapped user's filesystem rights.
function install(target, extra, notifyUrl) {
  if (target.uid === undefined) return installHere(target.home, extra, notifyUrl);
  var child = osUsers.wrapSpawnAsUser(process.execPath, [__filename], {
    uid: target.uid, gid: target.gid, cwd: target.home, timeout: 10000, encoding: "utf8",
    env: { HOME: target.home, CLAY_INSTALL_CLAUDE_SETTINGS: process.env.CLAY_INSTALL_CLAUDE_SETTINGS },
    input: JSON.stringify({ target: target, extra: extra, notifyUrl: notifyUrl }),
    stdio: ["pipe", "pipe", "pipe"],
  });
  return JSON.parse(require("node:child_process").execFileSync(child.command, child.args, child.options));
}

function installStartup(users, isolated, notifyUrl) {
  var totals = { hooks: 0, rules: 0, errors: 0 };
  var accounts = isolated ? users.getAllUsers() : [null];
  accounts.forEach(function (account) {
    try {
      var target = isolated ? targetFor(account, true) : { home: require("node:os").homedir() };
      if (!target) return;
      var extra = isolated ? users.getClaudeUserAllowList(account.id) : users.getSharedClaudeAllowList();
      var result = install(target, extra, notifyUrl);
      totals.hooks += result.hooks;
      totals.rules += result.rules;
      totals.errors += result.errors;
    } catch (error) { totals.errors++; }
  });
  return totals;
}

if (require.main === module) {
  var input = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  if (process.getuid() !== input.target.uid || process.getgid() !== input.target.gid) process.exit(1);
  process.umask(0o077);
  process.stdout.write(JSON.stringify(installHere(input.target.home, input.extra, input.notifyUrl)));
}

module.exports = { targetFor: targetFor, install: install, installStartup: installStartup };
