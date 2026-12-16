// Passive local discovery of sessions that vendor CLIs saved on disk.
// Each provider exposes listSessions(options) resolving to
// [{ id, title, createdAt, lastActivity, history? }] for exactly options.cwd.
// Providers are read-only and bounded: they never spawn a CLI, open a
// network connection or read live process state. Their file and SQLite reads
// are synchronous, so callers should run them off the main thread.
// Vendors without a verified on-disk format are intentionally absent so
// callers can use their own fallback.
module.exports = {
  antigravity: { listSessions: require("./discover-local-antigravity").listSessions },
  grok: { listSessions: require("./discover-local-grok").listSessions },
  junie: { listSessions: require("./discover-local-junie").listSessions },
  kimi: { listSessions: require("./discover-local-kimi").listSessions },
  kiro: { listSessions: require("./discover-local-kiro").listSessions },
  opencode: { listSessions: require("./discover-local-opencode").listSessions },
  qwen: { listSessions: require("./discover-local-qwen").listSessions },
};
