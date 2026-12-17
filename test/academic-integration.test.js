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
  await page.evaluate(function () {
    window.preview = async function (spec) {
      var api = await import('/modules/academic-index.js');
      var root = document.createElement('div');
      var label = await api.render(root, JSON.stringify(spec));
      document.querySelector('main').replaceChildren(root);
      return { label: label, text: root.textContent };
    };
  });
  return page;
}

test('PDB view loads on demand and releases its frame on return to points', async function (t) {
  var page = await start(t);
  await page.evaluate(function () {
    return window.preview({kind:'structure', pdb:'ATOM      1  CA  GLY A   1       1.000   2.000   3.000  1.00 10.00           C'});
  });
  var control = page.getByLabel('Structure representation');
  await control.selectOption({ index: 1 });
  await page.frameLocator('main iframe').locator('body[data-ready] canvas').first().waitFor();
  await control.selectOption({ index: 0 });
  assert.equal(await page.locator('main iframe').count(), 0);
});

test('symbolic maths and construction work after mounting detached content', async function (t) {
  var page = await start(t);
  var result = await page.evaluate(function () { return window.preview({ kind:'math', derivative:'sin(x)' }); });
  assert.match(result.text, /cos\(x\)/);
  var geometry = await page.evaluate(function () {
    return window.preview({kind:'geometry',objects:[
      {id:'A',type:'freePoint',x:1,y:2}, {id:'B',type:'point',x:4,y:6},
      {id:'C',type:'circle',center:'A',through:'B'}, {id:'D',type:'measurement',first:'A',second:'B'}
    ]});
  });
  assert.equal(typeof geometry.label, 'string');
  await page.locator('main svg').first().waitFor();
  await page.locator('main').getByText('5.000', {exact:true}).first().waitFor();
});

test('references use real style changes, preserve multiple entries and support TEI readings', async function (t) {
  var page = await start(t);
  var bib = '@article{a,author={Smith, Alice},title={Blue skies},journal={Test},year=2000}\n' +
    '@article{b,author={Jones, Robin},title={Red skies},journal={Test},year=2001}';
  await page.evaluate(function (s) { return window.preview({kind:'citation',bibtex:s}); }, bib);
  var styles = new Set(), exported;
  for (var name of ['APA','MLA','Chicago','BibTeX','CSL JSON']) {
    await page.getByLabel('Citation format').selectOption(name);
    var content = await page.locator('main p').textContent();
    assert.match(content, /blue skies/i);
    assert.match(content, /red skies/i);
    if (name === 'BibTeX') exported = content;
    styles.add(content);
  }
  assert.equal(styles.size, 5);
  var entries = JSON.parse(content);
  assert.equal(entries.length, 2);
  var result = await page.evaluate(function (csl) { return window.preview({kind:'citation',csl:csl}); }, entries);
  assert.match(result.text, /Jones/);
  assert.match(result.text, /Smith/);
  await page.evaluate(function (s) { return window.preview({kind:'citation',bibtex:s}); }, exported);
  await page.getByLabel('Citation format').selectOption('CSL JSON');
  var roundTrip = JSON.parse(await page.locator('main p').textContent());
  function fields(items) {
    return items.map(function (item) {
      return [item.title.toLowerCase(),item.author[0].family,item.issued['date-parts'][0][0]];
    }).sort();
  }
  assert.deepEqual(fields(roundTrip),fields(entries));
  var reading = await page.evaluate(function () {
    return window.preview({kind:'text',tei:'<body><p xml:id="p9"><app><lem>A</lem><rdg wit="X">B</rdg><rdg wit="Y">C</rdg></app><seg type="translation" xml:lang="en">One</seg><seg type="translation" xml:lang="fr">Un</seg><note>See appendix</note></p></body>'});
  });
  for (var word of ['p9','A → B (X)','A → C (Y)','[en] One','[fr] Un','See appendix']) assert.ok(reading.text.includes(word));
});

test('only a trusted click sends the exact DOI and mismatched metadata can be retried', async function (t) {
  var page = await start(t);
  var doi = '10.1234/Example';
  var requests = [];
  await page.route('https://api.crossref.org/**', async function (route) {
    requests.push(route.request().url());
    await route.fulfill({ headers: {'Access-Control-Allow-Origin':'*'}, json:{message:{
      DOI:requests.length === 1 ? '10.1234/wrong' : doi,
      type:'journal-article', title:['Example paper'], 'container-title':['Test'],
      author:[{family:'Smith', given:'Robin'}], issued:{'date-parts':[[2024]]}
    }}});
  });
  await page.evaluate(function (key) { return window.preview({kind:'citation',doi:key}); }, doi);
  var trigger = page.getByRole('button',{name:'Look up on Crossref'});
  await trigger.evaluate(function (b) { b.click(); });
  assert.equal(requests.length,0);
  await trigger.click();
  await page.locator('main output').filter({hasText:/failed/i}).waitFor();
  assert.equal(await page.getByLabel('Citation format').count(),0);
  await trigger.click();
  await page.getByLabel('Citation format').waitFor();
  assert.match(await page.locator('main p').textContent(), /Example paper/);
  assert.deepEqual(requests, Array(2).fill('https://api.crossref.org/works/' + encodeURIComponent(doi)));
});

test('local bindings exclude DOI lookups even inside a group', async function () {
  var api = await import('../lib/public/modules/answer-bindings.js');
  var spec = {kind:'citation',doi:'10.1234/Example'};
  assert.throws(function () { api.boundItems('clay-academic',spec); });
  assert.throws(function () { api.boundItems('clay-group',{views:[{language:'clay-academic',spec:spec}]}); });
});

test('matrix operations check operands and symbolic expressions reject assignments', async function (t) {
  var page = await start(t);
  function show(data) {
    return page.evaluate(function (spec) { return window.preview(Object.assign({kind:'math'},spec)); },data);
  }
  assert.equal((await show({matrix:[[1,2],[3,4]],operation:'det'})).text,'-2');
  await assert.rejects(show({matrix:[[1]],operation:'multiply',other:[[null]]}));
  await assert.rejects(show({derivative:'x=1'}));
  await assert.rejects(show({derivative:'x'.repeat(129)}));
});

test('unit conversions and complex operations keep the original answer format', async function (t) {
  var page = await start(t);
  function show(input) {
    return page.evaluate(function (spec) { return window.preview(Object.assign({kind:'math'}, spec)); }, input);
  }
  for (var example of [['ft','in',12],['kg','mg',1000000],['h','ms',3600000]]) {
    var result = await show({value:1,from:example[0],to:example[1]});
    assert.equal(result.text, '1 ' + example[0] + ' = ' + example[2] + ' ' + example[1]);
  }
  for (var pair of [['+','(4 + 6i)'],['-','(-2 − 2i)'],['*','(-5 + 10i)'],['/','(0.44 + 0.08i)']]) {
    var answer = await show({complex:[[1,2],[3,4]],operator:pair[0]});
    assert.equal(answer.text.split(' = ')[1], pair[1]);
  }
  await assert.rejects(show({value:1,from:'m',to:'kg'}));
  await assert.rejects(show({complex:[[1,2],[0,0]],operator:'/'}));
});

test('dragging a free point changes intersection, area and angle, then frees the board', async function (t) {
  var page = await start(t);
  var startPoint = await page.evaluate(async function () {
    await window.preview({kind:'geometry',objects:[
      {type:'point',id:'A',x:0,y:0},{type:'point',id:'B',x:4,y:0},
      {type:'freePoint',id:'C',x:2,y:3},{type:'line',id:'base',points:['A','B']},
      {type:'perpendicular',id:'height',point:'C',line:'base'},
      {type:'intersection',id:'D',first:'base',second:'height'},
      {type:'measurement',id:'distance',first:'A',second:'D'},
      {type:'measurement',id:'angle',measure:'angle',points:['B','A','C']},
      {type:'measurement',id:'area',measure:'area',points:['A','B','C']}
    ]});
    window.host = document.querySelector('clay-geometry-board');
    var box = window.host.getBoundingClientRect();
    var coords = window.host._geometryBoard.select('C').coords.scrCoords;
    return [box.left+coords[1],box.top+coords[2]];
  });
  var board = page.locator('clay-geometry-board');
  for (var value of ['2.000','56.31°','6.000']) assert.ok((await board.textContent()).includes(value),value);
  await page.mouse.move(startPoint[0],startPoint[1]);
  await page.mouse.down();
  await page.mouse.move(startPoint[0]+40,startPoint[1]-15,{steps:8});
  await page.mouse.up();
  for (var value of ['2.000','56.31°','6.000']) assert.ok(!(await board.textContent()).includes(value),value);
  var moved = await board.evaluate(function (host) {
    var c = host._geometryBoard.select('C'), d = host._geometryBoard.select('D');
    return {x:c.X(),y:c.Y(),footX:d.X(),footY:d.Y(),text:host.textContent};
  });
  assert.ok(Math.abs(moved.x-moved.footX)<1e-8 && Math.abs(moved.footY)<1e-8);
  assert.ok(moved.text.includes(moved.x.toFixed(3)));
  assert.ok(moved.text.includes((Math.atan2(moved.y,moved.x)*180/Math.PI).toFixed(2)+'°'));
  assert.ok(moved.text.includes((2*moved.y).toFixed(3)));
  await page.evaluate(function () { window.host.remove(); });
  await page.waitForFunction(function () { return window.host._geometryBoard === null; });
});

test('Crossref books, chapters and conference papers export the corresponding CSL types', async function (t) {
  var page = await start(t);
  var record;
  await page.route('https://api.crossref.org/**', async function (route) {
    await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'}, json:{message:record}});
  });
  for (var pair of [['journal-article','article-journal'],['book','book'],['book-chapter','chapter'],['proceedings-article','paper-conference']]) {
    record = {type:pair[0], title:['Sample work'], DOI:'10.1234/'+pair[0], publisher:'Sample Press',
      author:[{given:'Alex',family:'Example'}],issued:{'date-parts':[[2021]]}};
    if (pair[0] !== 'book') record['container-title'] = ['Collection'];
    if (pair[0] === 'book' || pair[0] === 'book-chapter') record.editor = [{given:'Casey',family:'Editor'}];
    if (pair[0] === 'book') delete record.author;
    await page.evaluate(function (doi) { return window.preview({kind:'citation',doi:doi}); },record.DOI);
    await page.getByRole('button',{name:'Look up on Crossref'}).click();
    await page.getByLabel('Citation format').selectOption('CSL JSON');
    var entry = JSON.parse(await page.locator('main p').textContent())[0];
    assert.equal(entry.type,pair[1]);
    assert.equal(entry.DOI,record.DOI);
    assert.equal(entry.publisher,record.publisher);
    assert.equal(entry.title,record.title[0]);
    assert.deepEqual(entry.issued,record.issued);
    assert.deepEqual(entry.author,record.author);
    assert.deepEqual(entry.editor,record.editor);
    if (pair[0] !== 'book') assert.equal(entry['container-title'],'Collection');
  }
});

test('PDB and mmCIF rotate, zoom, highlight residues and switch representations', async function (t) {
  var page = await start(t);
  var pdb = [1,2,3,4].map(function (n) {
    return 'ATOM      '+n+'  CA  GLY A   '+n+'    '+(n*3.8).toFixed(3).padStart(8)+'   2.000   3.000  1.00 10.00           C';
  }).join('\n');
  var cif = ['data_example','loop_'].concat(['group_PDB','id','type_symbol','label_atom_id','label_comp_id','label_asym_id','label_seq_id','Cartn_x','Cartn_y','Cartn_z'].map(function (key) {
    return '_atom_site.'+key;
  }),[1,2,3,4].map(function (n) { return 'ATOM '+n+' C CA GLY A '+n+' '+(n*3.8)+' 2 3'; }),'#').join('\n');
  for (var spec of [{kind:'structure',pdb:pdb},{kind:'structure',cif:cif}]) {
    await page.evaluate(function (s) { return window.preview(s); },spec);
    function pixels() { return page.locator('main canvas').evaluate(function (el) { return el.toDataURL(); }); }
    var original = await pixels();
    await page.getByLabel('Rotate',{exact:true}).press('PageUp');
    var rotated = await pixels();
    assert.ok(original !== rotated);
    await page.getByLabel('Zoom',{exact:true}).press('PageUp');
    var zoomed = await pixels();
    assert.ok(zoomed !== rotated);
    await page.getByLabel('Highlight residue').selectOption({index:1});
    assert.ok(zoomed !== await pixels());
    await page.getByRole('button',{name:'Reset view'}).click();
    assert.ok(original === await pixels());
    for (var index of [1,2,0]) {
      await page.getByLabel('Structure representation').selectOption({index:index});
      if (index) await page.frameLocator('main iframe').locator('body[data-ready] canvas').first().waitFor();
    }
    assert.equal(await page.locator('main iframe').count(),0);
  }
});

test('supplied reaction drawings, aligned text and bounded atom inputs render without lookup', async function (t) {
  var page = await start(t);
  function show(s) { return page.evaluate(function (data) { return window.preview(data); },s); }
  await show({kind:'reaction',reversible:true,conditions:'Example',reactants:[{formula:'C2H4',smiles:'C=C'}],
    products:[{formula:'C2H6',smiles:'CC'}]});
  assert.equal(await page.locator('main svg[aria-label^="Molecular structure"]').count(),2);
  assert.match(await page.locator('main').innerText(),/⇌/);
  var rows = Array.from({length:24},function (_,i) {return {name:String(i),sequence:'A-'.repeat(1500)};});
  assert.match((await show({kind:'sequence',rows:rows})).label,/3000 columns/);
  await assert.rejects(show({kind:'sequence',rows:rows.concat(rows[0])}),/Invalid rows/);
  var atoms = Array.from({length:1500},function (_,i) {return ['C',i,0,0];});
  assert.match((await show({kind:'structure',atoms:atoms})).label,/1500 atoms/);
  await assert.rejects(show({kind:'structure',atoms:atoms.concat([atoms[0]])}),/Invalid atoms/);
  await assert.rejects(show({kind:'structure',atoms:atoms,pdb:'invalid'}),/Use one structure/);
});

test('both circle intersections can parent dependent perpendiculars in Chrome', async function (t) {
  var page = await start(t);
  var objects = [
    {type:'point',id:'O',x:0,y:0},{type:'point',id:'R',x:3,y:0},
    {type:'point',id:'H',x:0,y:4},{type:'line',id:'axis',points:['O','R']},
    {type:'circle',id:'ring',center:'O',through:'R'},
    {type:'intersection',id:'A',first:'axis',second:'ring',index:0},
    {type:'intersection',id:'B',first:'axis',second:'ring',index:1},
    {type:'perpendicular',id:'vertical',point:'A',line:'axis'},
    {type:'perpendicular',id:'horizontal',point:'H',line:'vertical'},
    {type:'intersection',id:'C',first:'vertical',second:'horizontal'},
    {type:'measurement',id:'width',points:['A','B']},
    {type:'measurement',id:'height',points:['A','C']}
  ];
  var result = await page.evaluate(async function (items) {
    await window.preview({kind:'geometry',objects:items});
    var host = document.querySelector('clay-geometry-board');
    var board = host._geometryBoard;
    return {positions:['A','B','C'].map(function (id) {
      var point = board.select(id);
      return [Math.round(point.X()),Math.round(point.Y())];
    }),text:host.textContent};
  },objects);
  var points = result.positions;
  assert.equal(Math.abs(points[0][0]),3);
  assert.equal(points[1][0],-points[0][0]);
  assert.deepEqual(points[2],[points[0][0],4]);
  assert.match(result.text,/6\.000/);
  assert.match(result.text,/4\.000/);
  objects[6].index = 2;
  await assert.rejects(page.evaluate(function (items) {
    return window.preview({kind:'geometry',objects:items});
  },objects),/Invalid intersection branch/);
});

test('Crossref refuses unknown types and failed responses without automatic retries', async function (t) {
  var page = await start(t);
  var doi = '10.1234/Unknown', requests = [];
  await page.route('https://api.crossref.org/**', async function (route) {
    requests.push(route.request().url());
    var headers = {'Access-Control-Allow-Origin':'*'};
    if (requests.length === 1) return route.fulfill({headers:headers,status:503,body:''});
    if (requests.length === 2) return route.fulfill({headers:headers,json:{message:{
      DOI:doi,type:'dataset',title:['Test'], 'container-title':['Collection']
    }}});
    return route.fulfill({headers:headers,body:'x'.repeat(1024*1024+1)});
  });
  await page.evaluate(function (key) { return window.preview({kind:'citation',doi:key}); },doi);
  var trigger = page.getByRole('button',{name:'Look up on Crossref'});
  assert.equal(requests.length,0);
  for (var error of ['HTTP 503','Unsupported Crossref work type','exceeds 1 MB']) {
    await trigger.click();
    await page.locator('main output').filter({hasText:error}).waitFor();
    assert.equal(await page.getByLabel('Citation format').count(),0);
    assert.ok(await trigger.isEnabled());
  }
  assert.deepEqual(requests,Array(3).fill('https://api.crossref.org/works/'+encodeURIComponent(doi)));
});

test('geometry reports either coincident angle endpoint and recovers on movement', async function (t) {
  var page = await start(t);
  var values = await page.evaluate(async function () {
    await window.preview({kind:'geometry',objects:[
      {id:'A',type:'freePoint',x:0,y:0},{id:'B',type:'point',x:0,y:0},
      {id:'C',type:'freePoint',x:0,y:3},{id:'angle',type:'measurement',measure:'angle',points:['A','B','C']}
    ]});
    var host = document.querySelector('clay-geometry-board'), board = host._geometryBoard;
    function move(id,xy) {
      board.select(id).moveTo(xy,0);
      board.update();
      return host.textContent;
    }
    return [host.textContent,move('A',[2,0]),move('C',[0,0]),move('C',[2,2])];
  });
  for (var index of [0,2]) assert.match(values[index],/Undefined angle/);
  assert.match(values[1],/90\.00°/);
  assert.match(values[3],/45\.00°/);
});

test('large constructions preserve scale, visibility and readings without dynamic code', async function (t) {
  var page = await start(t);
  for (var width of [320, 390, 1100]) {
    await page.setViewportSize({width:width,height:800});
    var result = await page.evaluate(async function () {
      if (!window.violations) {
        window.violations = [];
        document.addEventListener('securitypolicyviolation', function (event) {
          if (event.blockedURI === 'eval') window.violations.push(event.violatedDirective);
        });
        var policy = document.createElement('meta');
        policy.httpEquiv = 'Content-Security-Policy';
        policy.content = "script-src 'self'";
        document.head.appendChild(policy);
      }
      document.querySelector('main').style.width = 'calc(100% - 64px)';
      var objects = [{id:'A',type:'freePoint',x:-100,y:100},{id:'B',type:'point',x:100,y:-100}];
      for (var i = 0; i < 40; i++) objects.push({id:'P'+i,type:'point',x:i,y:0});
      objects.push({id:'Diagonal',type:'measurement',points:['A','B']});
      for (var j = 0; j < 15; j++) objects.push({id:'Length'+j,type:'measurement',points:['A','P'+j]});
      await window.preview({kind:'geometry',objects:objects});
      await new Promise(function (resolve) { requestAnimationFrame(resolve); });
      var host = document.querySelector('clay-geometry-board');
      var parent = host.parentNode;
      host.remove();
      await Promise.resolve();
      parent.appendChild(host);
      if (host.querySelectorAll('.geometry-measurements output').length !== 16) throw Error('Expected one reading per measurement after remount');
      var board = host._geometryBoard;
      var inside = ['A','B'].every(function (id) {
        var xy = board.select(id).coords.scrCoords;
        return xy[1] > 0 && xy[1] < board.canvasWidth && xy[2] > 0 && xy[2] < board.canvasHeight;
      });
      return {inside:inside,ratio:board.unitX / board.unitY, text:host.innerText,
        overflow:Math.max(host.scrollHeight - host.clientHeight, host.scrollWidth - host.clientWidth), violations:window.violations};
    });
    assert.deepEqual(result.violations, []);
    assert.ok(result.inside);
    assert.ok(Math.abs(result.ratio - 1) < 0.01);
    assert.ok(result.overflow <= 1);
    assert.match(result.text,/Diagonal/);
    assert.match(result.text,/282\.843/);
  }
});

test('late DOI metadata cannot overwrite a fresh citation after reset', async function (t) {
  var page = await start(t);
  await page.evaluate(async function () {
    var api = await import('/modules/answer-renderers.js');
    var row = document.createElement('div');
    row.className = 'msg-assistant';
    var pre = document.createElement('pre');
    var code = document.createElement('code');
    code.className = 'language-clay-academic';
    code.textContent = JSON.stringify({kind:'citation',doi:'10.1234/demo'});
    pre.appendChild(code);
    row.appendChild(pre);
    document.querySelector('main').replaceChildren(row);
    window.requests = [];
    window.fetch = function (url, options) {
      // Deliberately deliver the first response even if its transport was cancelled.
      return new Promise(function (resolve) {
        window.requests.push({signal:options.signal, deliver:function (title) {
          resolve(new Response(JSON.stringify({message:{
            DOI:'10.1234/demo', type:'book', title:[title], publisher:'Example Press',
            issued:{'date-parts':[[2024]]}
          }})));
        }});
      });
    };
    api.renderAnswerBlocks(row);
  });
  var lookup = page.getByRole('button',{name:'Look up on Crossref'});
  await lookup.waitFor();
  await page.evaluate(function () {
    var signal = document.querySelector('.answer-content').previewController.signal;
    var remove = signal.removeEventListener;
    signal.removeEventListener = function (type, listener, options) {
      remove.call(this, type, listener, options);
      if (type === 'abort' && window.deliveredLate) window.finishedLate = true;
    };
  });
  await lookup.click();
  await page.getByRole('button',{name:'Reset'}).click();
  await page.waitForFunction(function () { return window.requests[0].signal.aborted; });
  await lookup.click();
  await page.evaluate(function () { window.requests[1].deliver('Current reference'); });
  var citation = page.locator('.answer-content p');
  await citation.waitFor();
  assert.match(await citation.textContent(), /Current reference/i);
  await page.evaluate(function () {
    window.deliveredLate = true;
    window.requests[0].deliver('Obsolete reference');
  });
  await page.waitForFunction(function () { return window.finishedLate; });
  assert.match(await citation.textContent(), /Current reference/i);
  assert.doesNotMatch(await page.locator('main').textContent(), /Obsolete reference|Crossref lookup failed/i);
  var format = page.getByLabel('Citation format');
  var first = await citation.textContent();
  await format.press('m');
  await format.press('Enter');
  assert.equal(await format.inputValue(), 'MLA');
  assert.notEqual(await citation.textContent(), first);
  for (var width of [390, 1100]) {
    await page.setViewportSize({width:width,height:800});
    for (var dark of [false, true]) {
      assert.equal(await page.evaluate(function () { return document.body.classList.contains('dark'); }), dark);
      var layout = await citation.evaluate(function (el) {
        var content = el.closest('.answer-content');
        return { overflow:content.scrollWidth - content.clientWidth,
          foreground:getComputedStyle(el).color, background:getComputedStyle(document.body).backgroundColor };
      });
      assert.ok(layout.overflow <= 1);
      assert.equal(layout.foreground, dark ? 'rgb(238, 238, 238)' : 'rgb(38, 38, 38)');
      assert.equal(layout.background, dark ? 'rgb(23, 23, 23)' : 'rgb(242, 242, 239)');
      await page.locator('#theme').click();
    }
  }
  assert.equal(await page.evaluate(function () { return window.requests.length; }), 2);
});

test('plain text style fixtures distinguish books from journal articles', async function () {
  var compute = (await import('../lib/public/modules/academic-citation-compute.js')).compute;
  var formats = await compute({csl:[
    {type:'book',id:'b',title:'Atlas',author:[{family:'Example',given:'Avery'}],
      publisher:'Imaginary Press',issued:{'date-parts':[[2021]]}},
    {type:'article-journal',id:'j',title:'Motion',author:[{family:'Sample',given:'Jordan'}],
      'container-title':'Journal of Imaginary Results',volume:'12',issue:'3',page:'41-58',issued:{'date-parts':[[2022]]}}
  ]});
  assert.equal(formats.APA.trim(), 'Example, A. (2021). Atlas. Imaginary Press.\n' +
    'Sample, J. (2022). Motion. Journal of Imaginary Results, 12(3), 41–58.');
  assert.equal(formats.MLA.trim(), 'Example, Avery. Atlas. Imaginary Press, 2021.\n' +
    'Sample, Jordan. “Motion.” Journal of Imaginary Results, vol. 12, no. 3, 2022, pp. 41–58.');
  assert.equal(formats.Chicago.trim(), 'Example, Avery. 2021. Atlas. Imaginary Press.\n' +
    'Sample, Jordan. 2022. “Motion.” Journal of Imaginary Results 12 (3): 41–58.');
});

test('different editions survive generated BibTeX key collisions and reimport', async function (t) {
  var page = await start(t);
  var entries = [1, 2, 3].map(function (edition) {
    return { id:'ed' + edition, type:'book', title:'Example', edition:edition,
      publisher:'Press ' + edition, author:[{family:'Doe'}] };
  });
  entries[2]['citation-key'] = 'DoeExample_2';
  await page.evaluate(function (csl) { return window.preview({kind:'citation', csl:csl}); }, entries);
  await page.getByLabel('Citation format').selectOption('BibTeX');
  var bib = await page.locator('main p').textContent();
  assert.deepEqual(Array.from(bib.matchAll(/@book\{([^,]+),/g), function (match) {
    return match[1];
  }), ['DoeExample', 'DoeExample_3', 'DoeExample_2']);
  await page.evaluate(function (text) { return window.preview({kind:'citation', bibtex:text}); }, bib);
  for (var format of ['APA','Chicago','MLA']) {
    await page.getByLabel('Citation format').selectOption(format);
    var output = await page.locator('main p').textContent();
    for (var edition of [1,2,3]) assert.ok(output.includes('Press ' + edition), output);
  }
});
