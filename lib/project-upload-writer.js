// Runs in a dedicated process with the requesting account's filesystem rights.
// Hold each directory as the process cwd instead of reopening a path from the
// daemon after checking it. Only create missing folders below the chosen one.
var fs = require('node:fs');
var path = require('node:path');
var crypto = require('node:crypto');
var job = JSON.parse(process.argv[1]);

function enter(name, create) {
  if (create) {
    try { fs.mkdirSync(name, { mode: 0o755 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  var before = fs.lstatSync(name);
  if (!before.isDirectory()) throw new Error('Invalid folder');
  process.chdir(name);
  var after = fs.statSync('.');
  if (before.dev !== after.dev || before.ino !== after.ino) throw new Error('Folder changed');
}

function verifyDirectory(expected) {
  var actual = fs.statSync('.');
  var selected = fs.lstatSync(expected);
  if (!selected.isDirectory() || actual.dev !== selected.dev || actual.ino !== selected.ino ||
      fs.realpathSync(expected) !== expected) throw new Error('Destination changed');
}

function publish(chunks) {
  verifyDirectory(job.directory);
  job.parents.forEach(function (name) { enter(name, true); });
  var destination = path.join.apply(path, [job.directory].concat(job.parents));
  verifyDirectory(destination);
  var temp = '.clay-upload-' + crypto.randomBytes(16).toString('hex');
  var fd = fs.openSync(temp, 'wx', 0o600);
  try {
    try {
      chunks.forEach(function (chunk) { fs.writeFileSync(fd, chunk); });
    } finally { fs.closeSync(fd); }
    // Linking publishes the complete file exclusively, including when two
    // clients choose the same name concurrently. Never replace a symlink.
    verifyDirectory(destination);
    fs.linkSync(temp, job.name);
  } finally { fs.unlinkSync(temp); }
}

async function run() {
  if (job.uid != null && (process.getuid() !== job.uid || process.getgid() !== job.gid)) throw new Error('Identity changed');
  var root = fs.statSync('.');
  if (root.dev !== job.dev || root.ino !== job.ino) throw new Error('Root changed');
  job.selected.forEach(function (name) { enter(name, false); });
  var chunks = [], size = 0;
  for await (var chunk of process.stdin) {
    size += chunk.length;
    if (size > job.size) throw new Error('Too large');
    chunks.push(chunk);
  }
  if (size !== job.size) throw new Error('Incomplete upload');
  process.once('message', function (message) {
    if (message !== 'publish') return process.exit(1);
    try { publish(chunks); }
    catch (error) { return process.exit(error.code === 'EEXIST' ? 2 : 1); }
    process.exit(0);
  });
  process.send('ready');
}

run().catch(function () { process.exit(1); });
