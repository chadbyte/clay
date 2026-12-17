var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var attachFileHTTP = require('../lib/project-file-http').attachFileHTTP;
var fsAsUser = require('../lib/os-users').fsAsUser;
var MAX_BYTES = require('../lib/project-pdf-preview').MAX_BYTES;

test('PDF previews use the mapped read and reject oversized or non-regular files', function (t) {
  var cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-pdf-read-'));
  t.after(function () { fs.rmSync(cwd, { recursive: true, force: true }); });
  var identity = { uid: 1001, gid: 1001 }, observed = [];
  var file = path.join(cwd, 'document.pdf'), bytes = Buffer.from('%PDF-1.4\n');
  fs.writeFileSync(file, bytes);
  fs.mkdirSync(path.join(cwd, 'folder.pdf'));
  var denied = false;
  var handler = attachFileHTTP({
    cwd: cwd,
    requestAccess: { fileScope: function () { return { identity: identity, projectBound: false }; } },
    fsAsUser: function (op, args, selected) {
      assert.equal(selected, identity);
      observed.push(op);
      if (denied) throw Object.assign(new Error('Denied'), { code: 'EACCES' });
      // Keep the production subprocess read, using the test runner's UID.
      return fsAsUser(op, args, {});
    },
  }).handleHTTP;
  function get(name) {
    var response = { writeHead: function (status) { this.status = status; }, end: function (body) { this.body = body; } };
    assert.equal(handler({ method: 'GET' }, response, '/api/file/pdf-preview?path=' + encodeURIComponent(name)), true);
    return response;
  }
  assert.deepEqual(get('document.pdf').body, bytes);
  assert.equal(get('folder.pdf').status, 415);
  fs.truncateSync(file, MAX_BYTES + 1);
  assert.equal(get('document.pdf').status, 413);
  denied = true;
  assert.equal(get('document.pdf').status, 403);
  assert.deepEqual(observed, new Array(4).fill('read_pdf_preview'));
});
