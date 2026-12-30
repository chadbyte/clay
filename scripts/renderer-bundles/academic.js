var fs = require('fs');
var path = require('path');

module.exports = function (bundle) {
  bundle('math', "export { derivative, parse, unit, complex, add, subtract, multiply, divide, det, inv, transpose } from 'mathjs';", 'math.js');
  bundle('geometry', "import JXG from 'jsxgraph'; JXG.Options.jc.compile = false; export default JXG;", 'JSXGraph');
  bundle('molecule', "export { createViewer } from './node_modules/3dmol/build/3Dmol.es6-min.js';", '3Dmol.js');
  var citationEntry = "import '@citation-js/plugin-bibtex'; import '@citation-js/plugin-csl'; import { Cite, plugins } from '@citation-js/core'; export { Cite, plugins };";
  var styles = { mla: 'modern-language-association', chicago: 'chicago-author-date' };
  var credits = [];
  // The bundled CSL data has attribution requirements separate from the JS package.
  ['styles', 'locales'].forEach(function (kind) {
    var data = require('../../node_modules/@citation-js/plugin-csl/lib/' + kind + '.json');
    Object.keys(data).sort().forEach(function (name) {
      var info = data[name].match(/<info>[\s\S]*?<\/info>/);
      if (!info || !info[0].includes('<rights')) throw Error('Missing attribution for ' + name);
      credits.push('@citation-js/plugin-csl ' + kind + ' ' + name + '\n' + info[0]);
    });
  });
  Object.keys(styles).forEach(function (name) {
    var file = styles[name] + '.csl';
    var xml = fs.readFileSync(path.join(__dirname, '../csl', file), 'utf8');
    citationEntry += "plugins.config.get('@csl').styles.add('" + name + "'," + JSON.stringify(xml) + ");";
    credits.push('https://github.com/citation-style-language/styles/blob/master/' + file + '\n' + xml.match(/<info>[\s\S]*?<\/info>/)[0]);
  });
  bundle('citation', citationEntry, 'Citation.js');
  fs.appendFileSync(path.join(__dirname, '../../LICENSES/answer-citation.txt'), '\n' + credits.join('\n') + '\n');
};
