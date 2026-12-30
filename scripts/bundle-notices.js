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
    var files = fs.readdirSync(item.directory).filter(function (file) { return /^(LICEN[CS]E|COPYING|NOTICE)(\.|$)/i.test(file); });
    var licence = item.pkg.license;
    if (name === 'citeproc') {
      // The published manifest misidentifies the AGPL version. Check the shipped grant.
      var grant = fs.readFileSync(path.join(item.directory, 'LICENSE'), 'utf8');
      if (!/GNU Affero General Public License .AGPL.[\s\S]*?3 of the AGPL, or .*any later version/.test(grant)) {
        throw Error('Review citeproc licence terms');
      }
      licence = 'AGPL-3.0-or-later, see bundled licence';
    }
    notices.push('\n=== ' + name + '@' + item.pkg.version + ' (' + licence + ') ===\n');
    if (!files.length && name === 'astronomy-engine') {
      var notice = fs.readFileSync(path.join(item.directory, 'esm/astronomy.js'), 'utf8').split('*/')[0];
      if (notice.includes('MIT License') && notice.trim().endsWith('SOFTWARE.')) {
        notices.push(notice.slice(notice.indexOf('MIT License')).trim());
        return;
      }
    }
    if (!files.length && name === 'seedrandom') {
      var source = fs.readFileSync(path.join(item.directory, 'seedrandom.js'), 'utf8');
      var notice = source.slice(0, source.indexOf('*/'));
      if (notice.includes('Copyright 2019 David Bau') && notice.includes('Permission is hereby granted') && notice.trim().endsWith('SOFTWARE.')) { notices.push(notice.slice(2).trim()); return; }
      if (notice.includes('MIT License') && notice.trim().endsWith('SOFTWARE.')) {
        notices.push(notice.slice(notice.indexOf('MIT License')).trim());
        return;
      }
    }
    if (!files.length && name === 'javascript-natural-sort') {
      var credit = fs.readFileSync(path.join(item.directory, 'naturalSort.js'), 'utf8').split('*/')[0];
      if (credit.includes('MIT license') && credit.includes('Jim Palmer')) {
        notices.push(credit.replace(/\r/g, '') + '*/');
        var mit = fs.readFileSync(path.join(__dirname, '../node_modules/decimal.js/LICENCE.md'), 'utf8');
        if (!mit.includes('Permission is hereby granted')) throw new Error('Missing MIT text');
        notices.push(mit.slice(mit.indexOf('Permission is hereby granted')).trimEnd().replace(/\r/g, ''));
        return;
      }
    }
    if (!files.length && ['@citation-js/name', '@citation-js/date'].includes(name) &&
        item.pkg.license === 'MIT' && item.pkg.author === 'Lars Willighagen') {
      notices.push(fs.readFileSync(path.join(item.directory, '../core/LICENSE.md'), 'utf8'));
      return;
    }
    if (!files.length) throw new Error('Missing license for ' + name);
    files.forEach(function (file) { notices.push(fs.readFileSync(path.join(item.directory, file), 'utf8').replace(/\r\n/g, '\n')); });
  });
  fs.writeFileSync(path.join(__dirname, '../LICENSES/' + filename), notices.join('\n').replace(/[ \t]+$/gm, '').trimEnd() + '\n');
};
