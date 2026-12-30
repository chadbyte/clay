var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function setup(t) {
  var app = await fixture.start(0,{auth:true,mate:true});
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {});
  t.after(function () { return browser.close(); });
  var context = await browser.newContext({permissions:['clipboard-read','clipboard-write'],acceptDownloads:true});
  t.after(function () { return context.close(); });
  var page = await context.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  async function show(spec) {
    await page.evaluate(async function (data) {
      var registry = await import('/modules/answer-renderers.js');
      var row = document.createElement('div'); row.className='msg-assistant';
      var pre=document.createElement('pre'), code=document.createElement('code');
      code.className='language-clay-academic'; code.textContent=JSON.stringify(data); pre.append(code); row.append(pre);
      document.querySelector('main').replaceChildren(row); registry.renderAnswerBlocks(row);
    },spec);
    await page.locator('.answer-content select[aria-label="Citation format"]').waitFor();
  }
  return {page:page,show:show};
}

var book = {type:'book',id:'fictional-book',author:[{family:'Example',given:'Avery'}],title:'A Fictional Atlas',publisher:'Imaginary Press',issued:{'date-parts':[[2021]]}};
var journal = {type:'article-journal',id:'fictional-journal',author:[{family:'Sample',given:'Jordan'}],title:'A Fictional Study', 'container-title':'Journal of Imaginary Results',volume:'12',issue:'3',page:'41-58',issued:{'date-parts':[[2022]]}};

test('fictional references copy exact displayed text for every format',async function(t){
  var env=await setup(t),page=env.page;
  await env.show({kind:'citation',csl:[book,journal]});
  assert.equal(await page.locator('.answer-actions strong').textContent(),'References');
  var select=page.locator('.answer-content select'), result=page.locator('.answer-content p').first();
  for (var format of ['APA','MLA','Chicago','BibTeX','CSL JSON']) {
    await select.selectOption(format);
    var displayed=await result.textContent();
    await page.getByRole('button',{name:'Copy citation'}).click();
    await page.getByRole('button',{name:'Copy citation'}).waitFor();
    await page.locator('.answer-content output').getByText('Copied').waitFor();
    assert.equal(await page.evaluate(function(){return navigator.clipboard.readText();}),displayed);
  }
});

test('journal citation styles include year, journal, volume, issue and pages',async function(t){
  var env=await setup(t),page=env.page;
  await env.show({kind:'citation',csl:journal});
  var select=page.locator('.answer-content select'), result=page.locator('.answer-content p').first();
  assert.match(await result.textContent(),/Sample, J\. \(2022\).*Journal of Imaginary Results, 12\(3\), 41–58\./);
  await select.selectOption('MLA');
  assert.match(await result.textContent(),/Sample, Jordan\. “A Fictional Study\.” Journal of Imaginary Results, vol\. 12, no\. 3, 2022, pp\. 41–58\./);
  await select.selectOption('Chicago');
  assert.match(await result.textContent(),/Sample, Jordan\. 2022\. “A Fictional Study\.” Journal of Imaginary Results 12 \(3\): 41–58\./);
});

test('BibTeX and CSL downloads contain entries and round-trip through the renderer',async function(t){
  var env=await setup(t),page=env.page;
  await env.show({kind:'citation',csl:[book,journal]});
  var bibDownload=page.waitForEvent('download'); await page.getByRole('button',{name:'Download BibTeX'}).click();
  var bibEvent=await bibDownload;
  assert.equal(bibEvent.suggestedFilename(),'citation.bib');
  var bib=await bibEvent.createReadStream();
  var bibText=await new Promise(function(resolve,reject){var s='';bib.on('data',function(c){s+=c;});bib.on('end',function(){resolve(s);});bib.on('error',reject);});
  assert.match(bibText,/@book/); assert.match(bibText,/@article/);
  var jsonDownload=page.waitForEvent('download'); await page.getByRole('button',{name:'Download CSL JSON'}).click();
  var jsonEvent=await jsonDownload;
  assert.equal(jsonEvent.suggestedFilename(),'citation.json');
  var jsonStream=await jsonEvent.createReadStream();
  var jsonText=await new Promise(function(resolve,reject){var s='';jsonStream.on('data',function(c){s+=c;});jsonStream.on('end',function(){resolve(s);});jsonStream.on('error',reject);});
  assert.equal(JSON.parse(jsonText).length,2);
  await env.show({kind:'citation',bibtex:bibText});
  var bibView=await page.locator('.answer-content').textContent();
  for (var detail of ['A Fictional Atlas','Example','2021','A Fictional Study','Sample','2022']) assert.ok(bibView.includes(detail),'BibTeX round trip missing '+detail);
  await env.show({kind:'citation',csl:JSON.parse(jsonText)});
  var cslView=await page.locator('.answer-content').textContent();
  for (var cslDetail of ['A Fictional Atlas','Example','2021','A Fictional Study','Sample','2022']) assert.ok(cslView.includes(cslDetail),'CSL round trip missing '+cslDetail);
});

test('Crossref organisation names remain CSL literals in APA, BibTeX and CSL JSON',async function(t){
  var env=await setup(t),page=env.page;
  await page.route('https://api.crossref.org/works/**',function(route){
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({message:{DOI:'10.1234/org-demo',type:'journal-article',title:['An Organisational Study'],'container-title':['Fictional Journal'],issued:{'date-parts':[[2024]]},author:[{name:'The Imaginary Research Consortium'}],editor:[{given:'Riley',family:'Example'}]}})});
  });
  await page.evaluate(async function () {
    var registry=await import('/modules/answer-renderers.js');
    var row=document.createElement('div'); row.className='msg-assistant';
    var pre=document.createElement('pre'), code=document.createElement('code');
    code.className='language-clay-academic'; code.textContent=JSON.stringify({kind:'citation',doi:'10.1234/org-demo'});
    pre.append(code); row.append(pre); document.querySelector('main').replaceChildren(row); registry.renderAnswerBlocks(row);
  });
  await page.getByRole('button',{name:'Look up on Crossref'}).click();
  await page.waitForFunction(function(){return !!document.querySelector('.answer-content select');});
  var select=page.locator('.answer-content select'), result=page.locator('.answer-content p').first();
  assert.match(await result.textContent(),/The Imaginary Research Consortium/);
  await select.selectOption('BibTeX');
  assert.match(await result.textContent(),/The Imaginary Research Consortium/);
  await select.selectOption('CSL JSON');
  var parsed=JSON.parse(await result.textContent());
  assert.deepEqual(parsed[0].author,[{literal:'The Imaginary Research Consortium'}]);
  assert.deepEqual(parsed[0].editor,[{given:'Riley',family:'Example'}]);
});
