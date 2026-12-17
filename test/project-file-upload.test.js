var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var http = require('node:http');
var os = require('node:os');
var attach = require('../lib/project-file-http').attachFileHTTP;

async function fixture(t, options) {
  var root = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-upload-'));
  var cwd = path.join(root, 'project');
  fs.mkdirSync(cwd);
  var account = { id: 'owner', linuxUser: 'fixture' };
  var state = { allowed: true, project: true };
  var ctx = Object.assign({
    cwd: cwd, slug: 'demo',
    usersModule: { isMultiUser: function () { return true; },
      findUserById: function () { return account; },
      getEffectivePermissions: function () { return { fileBrowser: state.allowed }; } },
    opts: { canAccessProjectSlug: function () { return state.project; } }
  }, options);
  var handler = attach(ctx);
  var server = http.createServer(function (req, res) {
    req._clayUser = account;
    if (!handler.handleHTTP(req, res, req.url)) res.writeHead(404).end();
  });
  await new Promise(function (resolve) { server.listen(0, '127.0.0.1', resolve); });
  t.after(function () { server.close(); server.closeAllConnections(); fs.rmSync(root, { recursive: true, force: true }); });
  var base = 'http://127.0.0.1:' + server.address().port;
  async function put(file, body, directory, headers, query) {
    var url = base + '/api/file/upload?' + new URLSearchParams(Object.assign({
      file: file, directory: directory || '.', project: 'demo', account: 'owner'
    }, query));
    var res = await fetch(url, { method: 'PUT', body: body, headers: Object.assign({
      'content-type': 'application/octet-stream', 'x-clay-upload': '1'
    }, headers) });
    var result = await res.json();
    assert.equal(!!result.ok, res.status === 201);
    return res.status;
  }
  return { root: root, cwd: cwd, state: state, put: put };
}

test('upload preserves nested binary files and never overwrites an existing name', async function (t) {
  var f = await fixture(t);
  fs.mkdirSync(path.join(f.cwd, 'dest'));
  var data = Buffer.from([0, 255, 1, 3]);
  var file = 'Docs 1/sub/α + #%.bin';
  assert.equal(await f.put(file, data, 'dest'), 201);
  assert.equal(await f.put(file, 'different', 'dest'), 409);
  assert.deepEqual(fs.readFileSync(path.join(f.cwd, 'dest', file)), data);
  assert.equal(await f.put('empty.txt', Buffer.alloc(0)), 201);
  assert.equal(fs.statSync(path.join(f.cwd, 'empty.txt')).size, 0);
  var codes = await Promise.all([f.put('race', 'one'), f.put('race', 'two')]);
  assert.deepEqual(codes.sort(), [201, 409]);
  assert.deepEqual(fs.readdirSync(f.cwd).sort(), ['dest', 'empty.txt', 'race']);
});

test('upload distinguishes regular files from ignored directories and reserved metadata', async function (t) {
  var f = await fixture(t);
  assert.equal(await f.put('src/BUILD', 'rules'), 201);
  assert.equal(fs.readFileSync(path.join(f.cwd, 'src', 'BUILD'), 'utf8'), 'rules');
  assert.equal(await f.put('dist', 'data'), 201);
  assert.equal(await f.put('build/out', 'data'), 400);
  assert.equal(await f.put('out', 'data', 'build'), 400);
  assert.equal(await f.put('.git', 'data'), 400);
  assert.equal(await f.put('src/.clay', 'data'), 400);
});

test('upload refuses invalid destinations, symlinks, missing roots and traversal', async function (t) {
  var f = await fixture(t);
  for (var name of ['../outside', 'a/../../x', '/tmp/x', 'a\\b', '.git/config', '.clay/x', 'a//b', 'a/./x', 'nul\0x']) {
    assert.equal(await f.put(name, 'x'), 400, name);
  }
  fs.symlinkSync(f.root, path.join(f.cwd, 'escape'), 'dir');
  assert.equal(await f.put('escape/outside', 'x'), 422);
  assert.equal(await f.put('outside', 'x', 'escape'), 422);
  assert.equal(await f.put('outside', 'x', 'missing'), 422);
  fs.writeFileSync(path.join(f.root, 'existing'), 'original');
  fs.symlinkSync(path.join(f.root, 'existing'), path.join(f.cwd, 'alias'));
  assert.equal(await f.put('alias', 'x'), 409);
  assert.equal(fs.readFileSync(path.join(f.root, 'existing'), 'utf8'), 'original');
  assert.equal(fs.existsSync(path.join(f.root, 'outside')), false);
});

test('upload binds the account, project, browser origin and live permission', async function (t) {
  var f = await fixture(t);
  assert.equal(await f.put('x', 'x', '.', { 'x-clay-upload': '' }), 403);
  assert.equal(await f.put('x', 'x', '.', { 'sec-fetch-site': 'cross-site' }), 403);
  assert.equal(await f.put('x', 'x', '.', {}, { account: 'other' }), 403);
  assert.equal(await f.put('x', 'x', '.', {}, { project: 'other' }), 403);
  f.state.project = false;
  assert.equal(await f.put('x', 'x'), 403);
  f.state.project = true;
  f.state.allowed = false;
  assert.equal(await f.put('x', 'x'), 403);
  assert.deepEqual(fs.readdirSync(f.cwd), []);
});

test('upload rechecks access before creating folders and refuses unresolved OS users', async function (t) {
  var calls = 0;
  var f = await fixture(t, { requestAccess: { fileScope: function () {
    if (++calls > 1) throw new Error('Revoked');
    return { identity: null };
  } } });
  assert.equal(await f.put('a/b', 'bytes'), 403);
  assert.deepEqual(fs.readdirSync(f.cwd), []);
  var isolated = await fixture(t, { osUsers: true, getOsUserInfoForReq: function () { return null; } });
  assert.equal(await isolated.put('x', 'x'), 403);
  assert.deepEqual(fs.readdirSync(isolated.cwd), []);
});

test('mapped upload runs the writer with verified OS credentials', { skip: !process.getuid || !process.getuid() }, async function (t) {
  var f = await fixture(t, { osUsers: true, getOsUserInfoForReq: function () {
    return { user: 'fixture', uid: process.getuid(), gid: process.getgid() };
  } });
  assert.equal(await f.put('mapped', 'x'), 201);
  var stat = fs.statSync(path.join(f.cwd, 'mapped'));
  assert.equal(stat.uid, process.getuid());
  assert.equal(stat.mode & 0o777, 0o600);
});

test('upload rejects missing and oversized lengths before starting a writer', function () {
  var upload = require('../lib/project-file-upload').handleUpload;
  [undefined, '52428801'].forEach(function (length) {
    var status;
    var req = { method: 'PUT', complete: true, headers: {
      'x-clay-upload': '1', 'content-type': 'application/octet-stream', 'content-length': length
    } };
    var res = { writeHead: function (value) { status = value; }, end: function () {} };
    assert.equal(upload({ slug: 'demo' }, {}, req, res, '/api/file/upload?project=demo&account=&directory=.&file=a'), true);
    assert.equal(status, 413);
  });
});

test('upload preserves all chunks of a large binary file', async function (t) {
  var f = await fixture(t);
  var data = require('node:crypto').randomBytes(1024 * 1024 + 7);
  assert.equal(await f.put('larger.bin', data), 201);
  assert.deepEqual(fs.readFileSync(path.join(f.cwd, 'larger.bin')), data);
});
