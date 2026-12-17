var fs = require("fs"), path = require("path");
var warmupFile = require("./claude-warmup-file");
function cleanupSdkWarmupSessions(REAL_HOME) {
  var projectsRoot = path.join(REAL_HOME, ".claude", "projects");
  var projectDirs;
  try { projectDirs = fs.readdirSync(projectsRoot, { withFileTypes: true }); }
  catch (e) { return; }

  var deleted = 0;
  var nowMs = Date.now();
  var MIN_AGE_MS = 60 * 1000;

  for (var di = 0; di < projectDirs.length; di++) {
    if (!projectDirs[di].isDirectory()) continue;
    var projDir = path.join(projectsRoot, projectDirs[di].name);
    var files;
    try { files = fs.readdirSync(projDir); } catch (e) { continue; }

    for (var fi = 0; fi < files.length; fi++) {
      var f = files[fi];
      if (!f.endsWith(".jsonl")) continue;
      var fp = path.join(projDir, f);

      var st;
      try { st = fs.statSync(fp); } catch (e) { continue; }
      if (nowMs - st.mtimeMs < MIN_AGE_MS) continue;
      if (warmupFile.inspect(fp, st) !== "warmup") continue;

      try { fs.unlinkSync(fp); deleted++; } catch (e) {}
    }
  }

  if (deleted > 0) {
    console.log("[daemon] Removed " + deleted + " stale SDK warmup session file(s)");
  }
}

module.exports = { cleanup: cleanupSdkWarmupSessions };
