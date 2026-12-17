var fs = require("fs");
var path = require("path");

var assetPath = /^\/pdf-preview-assets\/(legacy\/build\/pdf(?:\.worker)?\.min\.mjs|cmaps\/[\w.-]+\.bcmap|standard_fonts\/[\w.-]+\.(?:pfb|ttf)|wasm\/[\w.-]+\.(?:js|wasm))$/;
var types = { ".js": "application/javascript", ".mjs": "application/javascript", ".wasm": "application/wasm" };

function servePdfAsset(url, req, res) {
  if (req.method !== "GET") return false;
  var match = assetPath.exec(url);
  if (!match) return false;
  var bytes;
  try {
    var root = path.dirname(require.resolve("pdfjs-dist/package.json"));
    bytes = fs.readFileSync(path.join(root, match[1]));
  } catch (error) { return false; }
  res.writeHead(200, {
    "Content-Type": types[path.extname(match[1])] || "application/octet-stream",
    "Content-Length": bytes.length,
    "Cache-Control": "no-cache",
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; connect-src 'self'",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(bytes);
  return true;
}

module.exports = { servePdfAsset: servePdfAsset };
