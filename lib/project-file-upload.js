var fs = require('node:fs');
var path = require('node:path');
var spawn = require('node:child_process').spawn;
var wrapSpawnAsUser = require('./os-users').wrapSpawnAsUser;
var writer = fs.readFileSync(require.resolve('./project-upload-writer'), 'utf8');
var maxBytes = 50 * 1024 * 1024;
var active = 0;
var ignored = require('./project-file-path').IGNORED_DIRS;

function parts(value, includesFile) {
  if (!value || value.length > 4096) return null;
  var names = value.split('/');
  if (names.length > 64 || names.some(function (name, index) {
    var directory = !includesFile || index < names.length - 1;
    return !name || name === '.' || name === '..' || /[\\:"\x00-\x1f\x7f]|[. ]$/.test(name) ||
      ((directory || name.startsWith(".")) && ignored.has(name.toLowerCase())) ||
      Buffer.byteLength(name) > 255;
  })) return null;
  return names;
}

function handleUpload(ctx, access, req, res, urlPath) {
  if (req.method !== 'PUT' || !urlPath.startsWith('/api/file/upload?')) return false;
  function reply(status, error) {
    if (!req.complete) req.resume();
    if (!res.destroyed && !res.headersSent) {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(error ? { error: error } : { ok: true }));
    }
    return true;
  }
  var headers = req.headers;
  var query = new URLSearchParams(urlPath.slice(urlPath.indexOf('?')));
  var size = Number(headers['content-length']);
  if (headers['x-clay-upload'] !== '1' || headers['content-type'] !== 'application/octet-stream' ||
      (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin') ||
      query.get('project') !== ctx.slug || query.get('account') !== (req._clayUser && req._clayUser.id || '')) {
    return reply(403, 'Check the active project and account.');
  }
  if (!Number.isSafeInteger(size) || size < 0 || size > maxBytes) return reply(413, 'Choose a file of up to 50 MiB.');
  var selected = query.get('directory') === '.' ? [] : parts(query.get('directory'));
  var parents = parts(query.get('file'), true);
  if (!selected || !parents) return reply(400, 'Invalid upload path or excluded project folder.');
  var name = parents.pop();

  function authority() {
    var scope = access.fileScope(req);
    var user = scope.identity;
    if (ctx.osUsers && (!user || !Number.isSafeInteger(user.uid) || user.uid <= 0 ||
        !Number.isSafeInteger(user.gid) || user.gid < 0)) throw new Error('Invalid identity');
    var root = fs.realpathSync(ctx.cwd);
    var stat = fs.statSync(root);
    return { root: root, dev: stat.dev, ino: stat.ino, uid: user && user.uid, gid: user && user.gid,
      user: user && user.user, owner: ctx.getProjectOwnerId && ctx.getProjectOwnerId() };
  }

  var target;
  try { target = authority(); } catch (error) { return reply(403, 'File browser access denied.'); }
  if (active >= 4) return reply(429, 'Uploads are busy. Try again shortly.');
  var job = Object.assign({}, target, { directory: path.join.apply(path, [target.root].concat(selected)),
    selected: selected, parents: parents, name: name, size: size });
  var child;
  try {
    var spec = wrapSpawnAsUser(process.execPath, ['-e', writer, '--', JSON.stringify(job)], {
      cwd: target.root, uid: target.uid == null ? undefined : target.uid, gid: target.gid == null ? undefined : target.gid,
      env: { PATH: process.env.PATH }, stdio: ['pipe', 'ignore', 'ignore', 'ipc']
    });
    child = spawn(spec.command, spec.args, spec.options);
  } catch (error) { return reply(500, 'Could not start upload.'); }
  active++;
  var publishing = false;
  function cancel() { if (!publishing) child.kill(); }
  var timer = setTimeout(function () { child.kill(); }, 120000);
  req.once('aborted', cancel);
  res.once('close', cancel);
  child.stdin.on('error', function () { /* The exit code supplies the result. */ });
  child.once('error', function () { reply(500, 'Could not run upload.'); });
  child.once('message', function (message) {
    try {
      if (message !== 'ready' || !req.complete || res.destroyed ||
          JSON.stringify(authority()) !== JSON.stringify(target)) throw new Error('Context changed');
      child.send('publish');
      publishing = true;
    } catch (error) {
      cancel();
      reply(403, 'Project access changed during upload.');
    }
  });
  child.once('close', function (code) {
    active--;
    clearTimeout(timer);
    res.removeListener('close', cancel);
    req.removeListener('aborted', cancel);
    req.unpipe(child.stdin);
    if (code === 0 && publishing) reply(201);
    else if (code === 2) reply(409, 'A file with this name already exists.');
    else if (publishing && code === null) reply(500, 'Upload interrupted. Check the destination before retrying.');
    else reply(422, 'Could not create the file. Check the folder and write permissions.');
  });
  req.pipe(child.stdin);
  return true;
}

module.exports = { handleUpload: handleUpload };
