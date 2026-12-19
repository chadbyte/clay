var test = require('node:test');
var assert = require('node:assert/strict');
var setup = require('./fixtures/specialised-page.cjs');

var note = '<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note>';
var attributes = '<attributes><divisions>1</divisions></attributes>';
var forward = '<barline location="left"><repeat direction="forward"/></barline>';
var back = '<barline location="right"><repeat direction="backward"/></barline>';

function score(content) {
  return '<score-partwise><part><measure>' + attributes + content + '</measure></part></score-partwise>';
}

async function timing(page) {
  await page.getByText('Note timing',{exact:true}).click();
  return page.getByRole('table',{name:'Note timing'}).locator('tbody tr').evaluateAll(function (rows) {
    return rows.map(function (row) {
      return Array.from(row.cells).slice(-2).map(function (cell) { return Number(cell.textContent); });
    });
  });
}

async function checkLoop(page, duration) {
  await page.evaluate(function () {
    window.AudioContext = class extends AudioContext {
      createBufferSource() {
        window.sourceNode = super.createBufferSource();
        return window.sourceNode;
      }
    };
  });
  await page.getByLabel('Loop').check();
  await page.getByText('Play',{exact:true}).click();
  await page.getByText('Playing',{exact:true}).waitFor();
  assert.equal(await page.evaluate(function () { return window.sourceNode.buffer.duration; }),duration);
  await page.getByText('Stop',{exact:true}).click();
}

test('repeat restores the preceding tempo in the timing table and audio buffer', async function (t) {
  var {page,show} = await setup(t);
  var xml = score('<sound tempo="60"/>' + note + '</measure><measure>' + forward +
    note + '<sound tempo="120"/>' + note + back + '</measure><measure>' + note);
  await show({kind:'musicxml',xml});
  assert.deepEqual(await timing(page),[[0,1],[1,1],[2,0.5],[2.5,1],[3.5,0.5],[4,0.5]]);
  await checkLoop(page,4.5);
});

test('implicit repeat restores initial tempo before a mid-note change on each pass', async function (t) {
  var {page,show} = await setup(t);
  var xml = score('<sound tempo="60"><offset>0.5</offset></sound>' + note +
    back.replace('direction="backward"', 'direction="backward" times="3"'));
  await show({kind:'musicxml',xml});
  assert.deepEqual(await timing(page),[[0,0.75],[0.75,0.75],[1.5,0.75]]);
  var marks = await page.evaluate(async function (xml) {
    var api = await import('/modules/specialised-score.js');
    return api.score(document.createElement('div'),xml,undefined,240).tempos;
  },xml);
  assert.deepEqual(marks,[[0.5,60],[1,240],[1.5,60],[2,240],[2.5,60]]);
});

test('custom initial BPM applies on both passes before a mid-note tempo change', async function (t) {
  var {page,show} = await setup(t);
  var xml = score('<sound tempo="60"><offset>0.5</offset></sound>' + note + back);
  await show({kind:'musicxml',xml,bpm:240});
  // Half a beat at 240 BPM plus half a beat at 60 BPM on each pass.
  assert.deepEqual(await timing(page),[[0,0.625],[0.625,0.625]]);
  await checkLoop(page,1.25);
});
