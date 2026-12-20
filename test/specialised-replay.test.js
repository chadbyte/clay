var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function start(t) {
  var running = await fixture.start(0);
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(4000);
  await page.goto(running.url);
  return page;
}

test('PGN alternatives replace the previous move and SGF branches continue the position', async function (t) {
  var page = await start(t);
  for (var data of [
    { kind:'pgn', pgn:'1. e4 e5 (1... c5 (1... c6)) 2. Nf3', expected:'c6' },
    { kind:'sgf', sgf:'(;SZ[9];B[aa](;W[ab])(;W[ac](;B[bb])(;B[bc])))', expected:'B[bc] · Captures B 0 / W 0' }
  ]) {
    await page.evaluate(async function (spec) {
      var api = await import('/modules/specialised-board.js');
      var root = document.querySelector('main');
      root.replaceChildren();
      await api.board(root, spec);
    }, data);
    await page.getByText('Variation 2').click();
    await page.locator('main input[type=range]').press('End');
    assert.ok((await page.locator('main output').filter({hasText:/^\d+ \/ \d+ ·/}).textContent()).endsWith(data.expected));
  }
});

test('chess analysis identifies the mating move and clears when stepping', async function (t) {
  var page = await start(t);
  await page.evaluate(async function () {
    var api = await import('/modules/specialised-board.js');
    var root = document.querySelector('main');
    root.replaceChildren();
    await api.board(root,{kind:'pgn',pgn:'1. f3 e5 2. g4 Qh4#'});
  });
  var slider = page.locator('main input[type=range]');
  await slider.press('End');
  await slider.press('ArrowLeft');
  var analyse = page.getByRole('button',{name:/analyse position/i});
  await analyse.click();
  var main = page.locator('main');
  assert.match(await main.innerText(), /Mate in one: Qh4#/);
  assert.match(await main.innerText(), /black/i);
  await slider.press('End');
  assert.doesNotMatch(await main.innerText(), /Turn: Black/i);
  await analyse.click();
  assert.match(await main.innerText(), /Checkmate: true/i);
});

test('analysis distinguishes stalemate, insufficient material and a changed variation', async function (t) {
  var page = await start(t);
  await page.evaluate(async function () {
    var api = await import('/modules/specialised-board.js');
    var root = document.querySelector('main');
    root.replaceChildren();
    await api.board(root,{kind:'pgn',fen:'7k/5Q2/6K1/8/8/8/8/8 b - - 0 1',
      variations:[{fen:'7k/8/6K1/8/8/8/8/8 w - - 0 1',pgn:''}]});
  });
  var analyse = page.getByRole('button',{name:'Analyse position'});
  var main = page.locator('main');
  await analyse.click();
  assert.match(await main.innerText(),/Legal moves: none.*Material balance: \+9.*Stalemate: true.*Draw: true/);
  await page.getByRole('button',{name:'Variation 1'}).click();
  assert.doesNotMatch(await main.innerText(),/Material balance/);
  await analyse.click();
  assert.match(await main.innerText(),/Turn: White.*Material balance: 0.*Stalemate: false.*Draw: true/);
});

test('SGF simple ko, capture totals and PGN repetition follow the selected frame', async function (t) {
  var page = await start(t);
  var ko = '(;SZ[9];B[ab];W[ac];B[ba];W[cc];B[cb];W[bd];B[ii];W[bb];B[bc]';
  function load(data) {
    return page.evaluate(async function (spec) {
      var api = await import('/modules/specialised-board.js');
      var root = document.querySelector('main');
      root.replaceChildren();
      await api.board(root,spec);
    },data);
  }
  var slider = page.locator('main input[type=range]');
  var main = page.locator('main');
  await load({kind:'sgf',sgf:ko+')'});
  await slider.press('End');
  assert.match(await main.innerText(),/Captures B 1 \/ W 0/);
  await slider.press('ArrowLeft');
  assert.match(await main.innerText(),/Captures B 0 \/ W 0/);
  await assert.rejects(load({kind:'sgf',sgf:ko+';W[bb])'}),/Invalid|Unsupported/i);
  await load({kind:'sgf',sgf:ko+';W[];B[];W[bb])'});
  await slider.press('End');
  assert.match(await main.innerText(),/Captures B 1 \/ W 1/);
  await load({kind:'pgn',pgn:'1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8'});
  await slider.press('End');
  var analyse = page.getByRole('button',{name:'Analyse position'});
  await analyse.click();
  assert.match(await main.innerText(),/Draw: true/);
  await slider.press('ArrowLeft');
  await analyse.click();
  assert.match(await main.innerText(),/Draw: false/);
});

test('six guitar strings and four bass strings use their distinct open tunings', async function (t) {
  var page = await start(t);
  for (var instrument of ['guitar','bass']) {
    var result = await page.evaluate(async function (instrument) {
      var api = await import('/modules/specialised-index.js');
      var root = document.querySelector('main');
      root.replaceChildren();
      await api.render(root,JSON.stringify({kind:'tab',instrument:instrument,frets:[Array(instrument === 'bass'?4:6).fill(0)]}));
      return root.textContent;
    },instrument);
    assert.ok(result.includes(instrument === 'bass'?'MIDI 28–43':'MIDI 40–64'));
  }
});

test('chess analysis lists all mating moves without changing the replay position', async function (t) {
  var page = await start(t);
  await page.evaluate(async function () {
    var api = await import('/modules/specialised-index.js');
    var root = document.querySelector('main');
    root.replaceChildren();
    await api.render(root,JSON.stringify({kind:'pgn',fen:'7k/5Q2/6K1/8/8/8/8/8 w - - 0 1',pgn:'1. Qg7#'}));
  });
  var analyse = page.getByRole('button',{name:'Analyse position'});
  var output = page.locator('main output').last();
  assert.equal(await output.textContent(),'');
  await analyse.click();
  var facts = await output.textContent();
  assert.match(facts,/Turn: White.*Material balance: \+9.*Check: false.*Checkmate: false.*Stalemate: false.*Draw: false/);
  var mates = ['Qe8#','Qf8#','Qg7#','Qh7#'];
  assert.deepEqual(facts.split('Mate in one: ')[1].split(', ').sort(),mates);
  var legal = facts.split('Legal moves: ')[1].split(' · ')[0].split(', ');
  assert.deepEqual(legal.filter(function (san) { return san.endsWith('#'); }).sort(),mates);
  await analyse.click();
  assert.equal(await output.textContent(),facts);
  await page.getByRole('button',{name:'Next',exact:true}).click();
  assert.equal(await output.textContent(),'');
  await analyse.click();
  assert.match(await output.textContent(),/Turn: Black.*Legal moves: none.*Check: true.*Checkmate: true.*Draw: false.*Mate in one: none/);
});

test('nested chess and Go forks jump to the selected move and preserve the return path',async function(t){
  var page=await start(t);
  for (var sample of [
    [{kind:'pgn',pgn:'1. e4 e5 (1... c5 2. Nf3 (2. Nc3) d6) 2. Nf3'},'Nc3','e5'],
    [{kind:'sgf',sgf:'(;SZ[9];B[aa](;W[ab])(;W[ac](;B[bb])(;B[bc])))'},'B[bc]','W[ab]']
  ]) {
    await page.evaluate(async function(spec){
      var api=await import('/modules/specialised-board.js');
      var root=document.querySelector('main');
      root.replaceChildren();
      await api.board(root,spec);
    },sample[0]);
    await page.locator('nav ul ul').getByText('Variation 2',{exact:true}).press('Enter');
    var status=page.locator('main output').first();
    assert.ok((await status.innerText()).startsWith('3 / 3 · '+sample[1]));
    await page.getByText('Previous',{exact:true}).click();
    assert.match(await status.innerText(),/^2 \/ 3/);
    await page.getByText('Main line',{exact:true}).click();
    assert.ok((await status.innerText()).includes(' · '+sample[2]));
  }
});

test('each guitar and bass string produces its own pitch on the assigned beat', async function (t) {
  var page = await start(t);
  // Play each string alone at fret 1, then leave one silent beat.
  for (var instrument of ['guitar','bass']) {
    var notes = instrument === 'guitar' ? [65,60,56,51,46,41] : [44,39,34,29];
    var frets = notes.map(function (_,i) {
      return notes.map(function (_,j) { return i === j ? 1 : null; });
    });
    frets.push(Array(notes.length).fill(null));
    await page.evaluate(async function (spec) {
      var root = document.querySelector('main');
      root.replaceChildren();
      await (await import('/modules/specialised-index.js')).render(root,JSON.stringify(spec));
    },{kind:'tab',instrument:instrument,frets:frets,bpm:60});
    var rows = await page.locator('table[aria-label="Note timing"] tbody tr').evaluateAll(function (rows) {
      return rows.map(function (row) { return Array.from(row.cells,function (c) { return Number(c.textContent); }); });
    });
    assert.deepEqual(rows,notes.map(function (pitch,i) { return [pitch,i,1,i,1]; }));
    assert.ok((await page.locator('main').textContent()).includes('Total duration is ' + frets.length + ' s'));
  }
});
