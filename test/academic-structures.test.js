var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function setup(t) {
  var server = await fixture.start(0);
  t.after(function () { server.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({hasTouch:true});
  page.setDefaultTimeout(5000);
  await page.goto(server.url);
  await page.evaluate(function () {
    window.show = async function (spec) {
      var api = await import('/modules/answer-renderers.js');
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      code.className = 'language-clay-academic';
      code.textContent = JSON.stringify(spec);
      pre.appendChild(code);
      row.appendChild(pre);
      document.querySelector('main').replaceChildren(row);
      api.renderAnswerBlocks(row);
    };
  });
  return page;
}

// Illustrative backbone coordinates, intentionally unrelated to real sequences.
function sample(polymer, format) {
  var protein = polymer === 'protein';
  var atom = protein ? 'CA' : 'P';
  var residue = protein ? 'GLY' : polymer === 'DNA' ? 'DA' : 'A';
  var rows = [[0,0,0],[3,1,1],[6,0,2],[9,2,2]];
  if (format === 'pdb') {
    return {kind:'structure',pdb:rows.map(function (xyz,i) {
      return 'ATOM  '+String(i+1).padStart(5)+'  '+atom.padEnd(4)+residue.padStart(3)+' A'+
        String(i+1).padStart(4)+'    '+xyz.map(function (n) { return n.toFixed(3).padStart(8); }).join('')+
        '  1.00 10.00          '+atom[0].padStart(2);
    }).join('\n')};
  }
  return {kind:'structure',cif:['data_test','loop_'].concat(
    ['label_atom_id','type_symbol','Cartn_x','Cartn_y','Cartn_z','label_asym_id','label_seq_id','label_comp_id'].map(function (key) {
      return '_atom_site.'+key;
    }), rows.map(function (xyz,i) {
      return [atom,atom[0]].concat(xyz,'A',i+1,residue).join(' ');
    }), '#').join('\n')};
}

async function pixels(frame) {
  return frame.locator('body[data-ready] canvas').first().evaluate(function (canvas) {
    var target = document.createElement('canvas');
    target.width = 200;
    target.height = 140;
    var ctx = target.getContext('2d');
    ctx.drawImage(canvas,0,0,200,140);
    var data = ctx.getImageData(0,0,200,140).data;
    var count = 0, hash = 0;
    for (var i = 3; i < data.length; i += 4) {
      if (data[i] > 10) { count++; hash = (hash * 31 + i) >>> 0; }
    }
    return {count:count,hash:hash};
  });
}

test('protein, DNA and RNA produce distinct nonblank WebGL views in both coordinate formats', async function (t) {
  var page = await setup(t);
  for (var polymer of ['protein','DNA','RNA']) {
    for (var format of ['pdb','cif']) {
      var mobile = format === 'cif';
      await page.setViewportSize({width:mobile ? 390 : 1080,height:850});
      if (await page.locator('body.dark').count() !== Number(mobile)) await page.locator('#theme').click();
      await page.evaluate(function (spec) { return window.show(spec); },sample(polymer,format));
      var mode = page.getByLabel('Structure representation');
      var frame = page.frameLocator('main iframe');
      var results = [];
      for (var index of [1,2]) {
        await mode.selectOption({index:index});
        var initial = await pixels(frame);
        assert.ok(initial.count > 15 && initial.count < 27000, polymer+' '+format+' '+index+' '+initial.count);
        results.push(initial.hash);
        await page.getByRole('button',{name:'Rotate right'}).press('Enter');
        var rotated = await pixels(frame);
        assert.notEqual(rotated.hash,initial.hash);
        await page.getByRole('button',{name:'Zoom in'}).tap();
        var zoomed = await pixels(frame);
        assert.ok(zoomed.count > rotated.count, JSON.stringify({polymer,format,index,initial,rotated,zoomed}));
        await page.getByRole('button',{name:'Reset camera'}).click();
        assert.deepEqual(await pixels(frame),initial);
      }
      assert.notEqual(results[0],results[1]);
      await mode.selectOption({index:0});
      assert.equal(await page.locator('main iframe').count(),0);
    }
  }
});

test('ambiguous records are rejected and crowded coordinates stay in the point view', async function (t) {
  var page = await setup(t);
  var cif = sample('DNA','cif').cif;
  for (var spec of [{cif:cif+'\n'+cif},{cif:cif.replace('loop_','loop_\n_atom_site.type_symbol')},
    {pdb:'MODEL        1\n'+sample('RNA','pdb').pdb+'\nENDMDL\nMODEL        2'},
    {atoms:Array(1501).fill(['C',0,0,0])}]) {
    await page.evaluate(function (data) { return window.show(data); },Object.assign({kind:'structure'},spec));
    await page.locator('main pre[data-answer="unavailable"]').waitFor();
  }
  var dense = cif.replace('#',Array(17).fill('P P 1 1 1 A 5 DA').join('\n')+'\n#');
  await page.evaluate(function (data) { return window.show(data); },{kind:'structure',cif:dense});
  await page.getByLabel('Structure representation').selectOption({index:1});
  await page.getByText(/Too many overlapping atoms/).waitFor();
  assert.equal(await page.locator('main iframe').count(),0);
});

test('isotopes, charges, coefficients and reversible reactions have separate notation', async function (t) {
  var page = await setup(t);
  await page.evaluate(function () {
    return window.show({kind:'reaction',reversible:true,reactants:[{isotope:18,formula:'O2',charge:'2-'}],products:[{formula:'2O',charge:'-'}]});
  });
  await page.locator('main sub').waitFor();
  assert.deepEqual(await page.locator('main sup').allTextContents(), ['18','2-','-']);
  assert.deepEqual(await page.locator('main sub').allTextContents(), ['2']);
  assert.match(await page.locator('.answer-content').textContent(),/⇌2O/);
});

test('academic previews release frame, canvas, worker and DOM reservations across repeated cycles', async function (t) {
  var page = await setup(t);
  var remote = [];
  page.on('request',function (request) {
    if (new URL(request.url()).origin !== new URL(page.url()).origin) remote.push(request.url());
  });
  await page.evaluate(function () {
    window.jobs = new Set();
    window.Worker = class extends Worker {
      constructor(url, options) { super(url, options); window.jobs.add(this); }
      terminate() { window.jobs.delete(this); super.terminate(); }
    };
  });
  for (var i = 0; i < 3; i++) {
    await page.evaluate(function (spec) { return window.show(spec); },sample('RNA','cif'));
    await page.getByLabel('Structure representation').selectOption({index:1});
    var frame = page.frameLocator('main iframe');
    assert.ok((await pixels(frame)).count > 15);
    await page.getByRole('button',{name:'Expand',exact:true}).click();
    assert.ok((await pixels(frame)).count > 15);
    await page.getByRole('button',{name:'Close',exact:true}).click();
    await page.locator('dialog').waitFor({state:'detached'});
    await page.getByRole('button',{name:'Reset',exact:true}).click();
    await page.locator('main iframe').waitFor({state:'detached'});
    await page.evaluate(function () { return window.show({kind:'math',derivative:'x^2'}); });
    await page.locator('main .answer-content output').waitFor();
    await page.evaluate(function () { return window.show({kind:'citation',csl:{title:'Example',type:'book'}}); });
    await page.getByLabel('Citation format').waitFor();
    assert.equal(await page.evaluate(function () { return window.jobs.size; }),0);
    await page.evaluate(function () { document.querySelector('main').replaceChildren(); });
    await page.evaluate(async function () {
      var resources = await import('/modules/answer-registry/resources.js');
      var limits = (await import('/modules/answer-registry/catalog.js')).hostLimits;
      resources.reserve(null,limits.liveBytes,limits.liveElements)();
    });
  }
  assert.deepEqual(remote,[]);
});

test('construction controls move only the chosen free point and reject out-of-range edits', async function (t) {
  var page = await setup(t);
  await page.setViewportSize({width:320,height:800});
  await page.evaluate(function () {
    return window.show({kind:'geometry',objects:[
      {type:'point',id:'A',x:0,y:0},{type:'freePoint',id:'B',x:3,y:4},
      {type:'freePoint',id:'C',x:1,y:2},{type:'measurement',id:'Distance',points:['A','B']}
    ]});
  });
  var select = page.getByLabel('Move point',{exact:true});
  await select.waitFor();
  assert.deepEqual(await select.locator('option').allTextContents(),['B','C']);
  var x = page.getByLabel('Point x',{exact:true});
  var y = page.getByLabel('Point y',{exact:true});
  await x.fill('0');
  await x.press('Enter');
  await page.getByText('4.000',{exact:true}).waitFor();
  await select.selectOption({index:1});
  assert.equal(await y.inputValue(),'2');
  await y.fill('101');
  await y.press('Tab');
  var state = await page.locator('clay-geometry-board').evaluate(function (host) {
    var board = host._geometryBoard;
    return [board.select('B').X(), board.select('C').Y(), board.options.jc.compile,
      host.scrollWidth <= host.clientWidth + 1];
  });
  assert.deepEqual(state,[0,2,false,true]);
});

test('maximum aligned rows and point count render while larger inputs return source', async function (t) {
  var page = await setup(t);
  for (var count of [24,25]) {
    await page.evaluate(function (n) {
      return window.show({kind:'sequence',rows:Array(n).fill({name:'Example',sequence:'A'.repeat(3000)})});
    },count);
    if (count === 24) {
      var alignment = page.getByRole('region',{name:/Sequence alignment, 3000/});
      await alignment.press('End');
      assert.ok(await alignment.evaluate(function (el) { return el.scrollLeft + el.clientWidth >= el.scrollWidth - 1; }));
      await alignment.press('Home');
      assert.equal(await alignment.evaluate(function (el) { return el.scrollLeft; }),0);
    } else await page.locator('main pre[data-answer="unavailable"]').waitFor();
  }
  await page.evaluate(function () {
    return window.show({kind:'structure',atoms:Array(1500).fill(['C',0,0,0])});
  });
  await page.locator('main canvas').waitFor();
  await page.evaluate(function () {
    return window.show({kind:'sequence',rows:[{name:'Too long',sequence:'A'.repeat(3001)}]});
  });
  await page.locator('main pre[data-answer="unavailable"]').waitFor();
});

test('hydrate multipliers stay on the baseline and coefficients precede isotopes', async function (t) {
  var page = await setup(t);
  await page.evaluate(function () {
    return window.show({kind:'reaction', reactants:[{formula:'CuSO4·5H2O'}],
      products:[{formula:'CuSO4'}, {formula:'5H2O', isotope:2}]});
  });
  await page.locator('main sub').first().waitFor();
  assert.deepEqual(await page.locator('main sub').allTextContents(), ['4','2','4','2']);
  assert.match(await page.locator('.answer-content').textContent(), /CuSO4·5H2O→CuSO4\+52H2O/);
});
