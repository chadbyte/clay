var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

test('generated voices retain SVG labels without standalone score disclosures', async function (t) {
  var view = await setup(t);
  var result = await view.page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    var xml = '<score-partwise><part-list><score-part id="P1"><part-name>Piano</part-name>' +
      '</score-part></part-list><part id="P1"><measure><attributes><divisions>1</divisions></attributes>' +
      '<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note>' +
      '</measure></part></score-partwise>';
    (await import('/modules/specialised-score.js')).score(root, xml);
    var generated = {
      last:root.lastElementChild.tagName.toLowerCase(),
      label:root.querySelector('svg').getAttribute('aria-label'),
      disclosures:root.querySelectorAll('details').length
    };
    var standalone = document.createElement('div');
    (await import('/modules/answer-abc.js')).render(standalone, 'X:1\nL:1/4\nK:C\nC |');
    return {generated:generated, standalone:standalone.querySelector('summary')?.textContent};
  });
  assert.deepEqual(result.generated, {
    last:'svg', label:'Piano · Staff 1 · Voice 1', disclosures:0
  });
  assert.equal(result.standalone, 'Score data');
});
