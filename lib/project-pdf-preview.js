var path = require("path");
var filePath = require("./project-file-path");

var MAX_BYTES = 5 * 1024 * 1024;

// Self-contained so the same bounded read can run under the mapped OS user.
function readPdf(file, limit, projectBound) {
  var fs = require("fs");
  function fail(code) { var error = new Error(code); error.code = code; throw error; }
  var flags = fs.constants.O_RDONLY | fs.constants.O_NONBLOCK;
  if (projectBound) flags |= fs.constants.O_NOFOLLOW;
  var fd = fs.openSync(file, flags);
  try {
    var before = fs.fstatSync(fd);
    if (!before.isFile()) fail("INVALID_PDF");
    if (before.size > limit) fail("PDF_TOO_LARGE");
    if (projectBound && fs.realpathSync(file) !== file) fail("PDF_CHANGED");
    var bytes = Buffer.alloc(before.size);
    var offset = 0;
    while (offset < bytes.length) {
      var count = fs.readSync(fd, bytes, offset, bytes.length - offset, offset);
      if (!count) fail("PDF_CHANGED");
      offset += count;
    }
    var after = fs.statSync(file);
    if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size ||
        before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs ||
        (projectBound && fs.realpathSync(file) !== file)) fail("PDF_CHANGED");
    if (bytes.toString("latin1", 0, 5) !== "%PDF-") fail("INVALID_PDF");
    return bytes;
  } finally { fs.closeSync(fd); }
}

function servePdfPreview(ctx, access, req, res, urlPath) {
  var headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  };
  try {
    var scope = access.fileScope(req);
    var requested = new URLSearchParams(urlPath.slice(urlPath.indexOf("?"))).get("path");
    if (path.extname(requested || "").toLowerCase() !== ".pdf") {
      throw filePath.failure("INVALID_PDF", "Select a PDF file.");
    }
    var file = filePath.resolveFilePath(ctx.cwd, requested, scope);
    var bytes = scope.identity ? ctx.fsAsUser("read_pdf_preview", { file: file, limit: MAX_BYTES }, scope.identity).buffer
      : readPdf(file, MAX_BYTES, scope.projectBound);
    res.writeHead(200, Object.assign(headers, {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": "attachment",
      "Content-Length": bytes.length,
    }));
    res.end(bytes);
  } catch (error) {
    var result = filePath.fileError(error);
    var code = /code: ['"](INVALID_PDF|PDF_TOO_LARGE|PDF_CHANGED)['"]/.exec(String(error.stderr || ""));
    var previewError = {
      INVALID_PDF: { status: 415, message: "This file is not a supported PDF." },
      PDF_TOO_LARGE: { status: 413, message: "PDF previews are limited to 5 MB." },
      PDF_CHANGED: { status: 409, message: "The file changed while loading. Refresh to try again." },
    }[code ? code[1] : error.code];
    result = previewError || result;
    res.writeHead(result.status, Object.assign(headers, { "Content-Type": "text/plain; charset=utf-8" }));
    res.end(result.status === 500 ? "Unable to read the PDF." : result.message);
  }
}

module.exports = { MAX_BYTES: MAX_BYTES, readPdf: readPdf, servePdfPreview: servePdfPreview };
