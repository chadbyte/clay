var fs = require('fs');
var path = require('path');
module.exports = function noticesFor(result, filename, header) {
  var packages = new Map();
  Object.keys(result.metafile.inputs).forEach(function (input) {
    if (input.indexOf('node_modules/') === -1) return;
    var directory = path.dirname(path.resolve(input));
    while (!fs.existsSync(path.join(directory, 'package.json'))) directory = path.dirname(directory);
    var pkg = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
    // Zod has subpath package metadata; retain its root license.
    while (!pkg.name) {
      directory = path.dirname(directory);
      if (fs.existsSync(path.join(directory, 'package.json'))) pkg = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
    }
    packages.set(pkg.name + '\0' + pkg.version, { directory: directory, pkg: pkg });
  });
  var notices = [header];
  Array.from(packages.keys()).sort().forEach(function (key) {
    var item = packages.get(key);
    var name = item.pkg.name;
    var files = fs.readdirSync(item.directory).filter(function (file) { return /^(LICENSE|COPYING|NOTICE)(\.|$)/i.test(file); });
    if (!files.length) throw new Error('Missing license for ' + name);
    notices.push('\n=== ' + name + '@' + item.pkg.version + ' (' + item.pkg.license + ') ===\n');
    files.forEach(function (file) { notices.push(fs.readFileSync(path.join(item.directory, file), 'utf8').replace(/\r\n/g, '\n')); });
  });
  fs.writeFileSync(path.join(__dirname, '../LICENSES/' + filename), notices.join('\n').trimEnd() + '\n');
};
