var test = require('node:test');
var assert = require('node:assert/strict');
var path = require('node:path');
var fs = require('node:fs');
var os = require('node:os');
var spawn = require('node:child_process').spawn;

var browser;
test.before(async function () {
  browser = await require('playwright').chromium.launch();
});
test.after(async function () {
  if (browser) await browser.close();
});

async function openPage(t, url) {
  var context = await browser.newContext({serviceWorkers:'block'});
  t.after(function () { return context.close(); });
  var page = await context.newPage();
  page.setDefaultTimeout(12000);
  // The shell normally loads icons from a CDN. Keep replay entirely offline.
  await page.addInitScript(function () { window.lucide = {createIcons:function () {}}; });
  await page.route('**/*', function (route) {
    if (route.request().url().startsWith(url + '/')) return route.continue();
    return route.abort();
  });
  await page.goto(url);
  return page;
}

test('chat reconnect replays a versioned 13-term legacy product as 13', async function (t) {
  var home = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-academic-replay-'));
  var previous = {CLAY_HOME:process.env.CLAY_HOME, CLAY_CONFIG:process.env.CLAY_CONFIG};
  process.env.CLAY_HOME = home;
  process.env.CLAY_CONFIG = path.join(home, 'daemon.json');
  t.after(function () {
    for (var key of Object.keys(previous)) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    fs.rmSync(home, {recursive:true, force:true});
  });
  var capture = require('./fixtures/history-replay-reconnect-sequence').captureReconnect;
  var source = JSON.stringify({rendererVersion:1, kind:'math', a:[Array(13).fill(1)], b:Array(13).fill([1])});
  var messages = capture({processing:false, history:[
    {type:'user_message', text:'Multiply these matrices.'},
    {type:'delta', text:'```clay-academic\n' + source + '\n```'},
    {type:'result', cost:0, usage:{input_tokens:10, output_tokens:20}},
    {type:'done', code:0}
  ]});
  assert.ok(messages.some(function (message) { return message.type === 'history_meta'; }));
  assert.ok(messages.some(function (message) { return message.type === 'history_done'; }));
  var server = spawn(process.execPath, [path.join(__dirname,'fixtures/history-replay-browser-server.js')]);
  t.after(function () { server.kill(); });
  var url = await new Promise(function (resolve, reject) {
    server.once('error', reject);
    server.stdout.once('data', function (chunk) { resolve(String(chunk).trim()); });
  });
  var page = await openPage(t, url);
  await page.waitForFunction(function () { return window.fixtureReady || window.fixtureErrors.length; });
  assert.deepEqual(await page.evaluate(function () { return window.fixtureErrors; }), []);
  var replay = await page.evaluate(async function (history) {
    var store = (await import('/modules/store.js')).store;
    var socket = window.fixtureSockets.at(-1);
    var states = [];
    // Replay starts and finishes synchronously when history_done flushes the batch.
    var unsubscribe = store.subscribe(function (state, previous) {
      if (!!state.replayingHistory !== !!previous.replayingHistory) states.push(state.replayingHistory);
    });
    try {
      for (var message of history) socket.onmessage({data:JSON.stringify(message)});
    } finally {
      unsubscribe();
    }
    return states;
  }, messages);
  assert.deepEqual(replay, [true, false]);
  var product = page.locator('#messages .msg-assistant .answer-content pre');
  await product.waitFor({state:'visible'});
  assert.deepEqual(await product.allTextContents(), ['13']);
  assert.deepEqual(await page.evaluate(function () { return window.fixtureErrors; }), []);
});

async function academicPage(t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var page = await openPage(t, app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

async function show(page, spec, refused) {
  var source = JSON.stringify(Object.assign({rendererVersion:1}, spec));
  await page.evaluate(async function (text) {
    var registry = await import('/modules/answer-renderers.js');
    var row = document.createElement('div');
    row.className = 'msg-assistant';
    var pre = document.createElement('pre');
    var code = document.createElement('code');
    code.className = 'language-clay-academic';
    code.textContent = text;
    pre.appendChild(code);
    row.appendChild(pre);
    document.querySelector('main').replaceChildren(row);
    registry.renderAnswerBlocks(row);
  }, source);
  var view = page.locator('main .answer-content');
  var fallback = page.locator('main pre[data-answer="unavailable"]');
  await view.or(fallback).waitFor();
  if (refused) {
    assert.equal(await view.count(), 0);
    assert.equal(await fallback.textContent(), source);
  } else {
    assert.equal(await view.count(), 1, source);
  }
  return view;
}

test('constant and zero polynomials differentiate to zero and the 25th coefficient belongs to x^24', async function (t) {
  var page = await academicPage(t);
  var coefficients = [7,-2].concat(Array(22).fill(0),3);
  for (var sample of [[[7],'0'], [[0],'0'], [Array(25).fill(0),'0'], [coefficients,'72x^23 − 2']]) {
    var view = await show(page, {kind:'math', polynomial:sample[0]});
    assert.equal(await view.locator('output').textContent(), 'f′(x) = ' + sample[1]);
  }
  await show(page, {kind:'math', polynomial:coefficients.concat(1)}, true);
});

async function drag(page, canvas, from, to) {
  await canvas.scrollIntoViewIfNeeded();
  var box = await canvas.boundingBox();
  async function move(point) {
    await page.mouse.move(box.x + point[0]*box.width, box.y + point[1]*box.height);
  }
  await move(from);
  await page.mouse.down();
  await move(to);
  await page.mouse.up();
}

test('circle area and circumference follow dragging, keyboard input and reset', async function (t) {
  var page = await academicPage(t);
  var view = await show(page, {kind:'geometry', radius:30});
  var output = view.locator('output');
  var initial = 'r = 30 · Area ≈ 2827.43 · Circumference ≈ 188.50';
  assert.equal(await output.textContent(), initial);
  await drag(page, view.locator('canvas'), [5/8,1/2], [3/4,1/2]);
  assert.equal(await output.textContent(), 'r = 60 · Area ≈ 11309.73 · Circumference ≈ 376.99');
  await view.getByLabel('Radius', {exact:true}).press('Home');
  assert.equal(await output.textContent(), 'r = 1 · Area ≈ 3.14 · Circumference ≈ 6.28');
  await view.getByText('Reset circle').click();
  assert.equal(await output.textContent(), initial);
  assert.equal(await view.getByLabel('Radius', {exact:true}).inputValue(), '30');
});

test('triangle angles and area follow dragging, keyboard input and reset', async function (t) {
  var page = await academicPage(t);
  var view = await show(page, {kind:'geometry', points:[[0,0],[60,0],[0,80]]});
  var output = view.locator('output');
  var initial = 'Area 2400 · A 90.0° · B 53.1° · C 36.9°';
  assert.equal(await output.textContent(), initial);
  // The canvas has a ten-unit margin. Move C down to form an isosceles right triangle.
  await drag(page, view.locator('canvas'), [1/12,1/4], [1/12,5/12]);
  assert.equal(await output.textContent(), 'Area 1800 · A 90.0° · B 45.0° · C 45.0°');
  await view.getByLabel('Bx', {exact:true}).press('End');
  assert.equal(await output.textContent(), 'Area 3000 · A 90.0° · B 31.0° · C 59.0°');
  await view.getByText('Reset triangle').click();
  assert.equal(await output.textContent(), initial);
  assert.equal(await view.getByLabel('Bx', {exact:true}).inputValue(), '60');
  assert.equal(await view.getByLabel('Cy', {exact:true}).inputValue(), '80');
});

test('PDB and reordered mmCIF columns preserve coordinates and residues across chains', async function (t) {
  var page = await academicPage(t);
  var pdb = [
    'ATOM      1  N   GLY A   7      -1.250   2.500   0.125  1.00 10.00           N',
    'ATOM      2  CA  GLY A   7       0.100   3.000  -0.375  1.00 10.00           C',
    'ATOM      3  O   SER B   7       8.750  -4.125   1.625  1.00 10.00           O'
  ].join('\n');
  var cif = [
    'data_example','loop_', '_atom_site.label_asym_id', '_atom_site.label_seq_id',
    '_atom_site.label_comp_id', '_atom_site.type_symbol', '_atom_site.label_atom_id',
    '_atom_site.Cartn_z', '_atom_site.Cartn_x', '_atom_site.Cartn_y',
    'A 7 GLY N N 0.125 -1.250 2.500',
    'A 7 GLY C CA -0.375 0.100 3.000',
    'B 7 SER O O 1.625 8.750 -4.125', '#'
  ].join('\n');
  var expected = [
    'Atom 1 · N · Position: -1.250, 2.500, 0.125 · Residue: A 7 GLY',
    'Atom 2 · C · Position: 0.100, 3.000, -0.375 · Residue: A 7 GLY',
    'Atom 3 · O · Position: 8.750, -4.125, 1.625 · Residue: B 7 SER'
  ].join('\n');
  for (var spec of [{kind:'structure', pdb:pdb}, {kind:'structure', cif:cif}]) {
    var view = await show(page, spec);
    await view.getByText('Atom coordinates', {exact:true}).click();
    assert.equal(await view.getByLabel('Source atom coordinates').textContent(), expected);
    assert.deepEqual(await view.getByLabel('Highlight residue').locator('option').allTextContents(),
      ['All residues','A 7 GLY','B 7 SER']);
  }
});

test('alignment retains terminal and internal gaps and marks only identical non-gap columns', async function (t) {
  var page = await academicPage(t);
  var view = await show(page, {kind:'sequence', rows:[
    {name:'First', sequence:'-AC-GT*-'},
    {name:'Second', sequence:'-AC-G-*-'},
    {name:'Third', sequence:'-AT-GT*-'}
  ]});
  assert.deepEqual(await view.locator('pre > span').allTextContents(), [
    'First','-AC-GT*-','Second','-AC-G-*-','Third','-AT-GT*-','Identical columns',' |  | | '
  ]);
});

test('reaction preserves five formulae on each side and refuses a sixth on either side', async function (t) {
  var page = await academicPage(t);
  function side(formulae) {
    return formulae.map(function (formula) { return {formula:formula}; });
  }
  var spec = {kind:'reaction', reversible:true, conditions:'Heat at 80 °C',
    reactants:side(['CO','H2','Cl2','Na','O2']), products:side(['HCl','NaCl','CO2','H2O','NaOH'])};
  var view = await show(page, spec);
  var conditions = view.getByText('Heat at 80 °C', {exact:true});
  assert.ok(await conditions.isVisible());
  assert.deepEqual(await conditions.locator('../..').locator(':scope > span').allTextContents(), [
    'CO','+','H2','+','Cl2','+','Na','+','O2','Heat at 80 °C⇌',
    'HCl','+','NaCl','+','CO2','+','H2O','+','NaOH'
  ]);
  for (var key of ['reactants','products']) {
    var oversized = structuredClone(spec);
    oversized[key].push({formula:'N2'});
    await show(page, oversized, true);
  }
});
