// Read only the shipping reference. Owner and project skill overrides must
// never change the product capabilities reported by canonical Clay.
var fs = require('node:fs');
var path = require('node:path');
var topics = ['catalog', 'basic', 'plots', 'academic', 'mathematics', 'engineering', 'specialised', 'bindings'];

async function reference(topic) {
  var result = {
    topics: topics.slice(),
    scope: 'Compose answers using the bundled formats. Local controls are temporary. No inspection of client state, remote manipulation or rendering acknowledgement.'
  };
  if (topic !== undefined) {
    if (!topics.includes(topic)) throw new Error('Unknown renderer reference');
    if (topic === 'catalog') {
      result.topic = topic;
      result.entries = (await import('./public/modules/answer-registry/catalog.js')).answerCapabilities();
      return result;
    }
    var file = topic === 'bindings' ? 'clay-a2ui/SKILL.md' : 'clay-renderers/' + topic + '.md';
    result.topic = topic;
    result.instructions = fs.readFileSync(path.join(__dirname, 'bundled-skills', file), 'utf8');
  }
  return result;
}

module.exports = { topics: topics, reference: reference };
