var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function start(t, options) {
  var running = await fixture.start(0);
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage(options || {});
  page.setDefaultTimeout(5000);
  await page.goto(running.url);
  await page.addStyleTag({url:running.url + '/css/base.css'});
  await page.evaluate(function () {
    // Keep fixture geometry, but let production tokens style the reading surface.
    for (var sheet of document.styleSheets) {
      if (sheet.ownerNode.tagName !== 'STYLE') continue;
      for (var rule of sheet.cssRules) {
        if (rule.selectorText === 'body' || rule.selectorText === 'body.dark') {
          rule.style.removeProperty('color');
          rule.style.removeProperty('background');
        }
      }
    }
    window.preview = async function (spec) {
      var api = await import('/modules/academic-index.js');
      var root = document.createElement('div');
      root.className = 'answer-content';
      var label = await api.render(root, JSON.stringify(spec));
      document.querySelector('main').replaceChildren(root);
      var reading = root.querySelector('output, p, pre');
      var expected = getComputedStyle(document.documentElement).color;
      if (!reading || getComputedStyle(reading).color !== expected) {
        throw Error('Rendered academic reading must use the production theme text colour');
      }
      return { label:label, text:root.textContent };
    };
  });
  return page;
}

async function setTheme(page, dark) {
  var colours = await page.evaluate(function (isDark) {
    var html = document.documentElement;
    html.classList.toggle('light-theme', isDark);
    var opposite = getComputedStyle(html).color;
    html.classList.toggle('light-theme', !isDark);
    return [opposite, getComputedStyle(html).color,
      getComputedStyle(html).getPropertyValue('--text').trim()];
  }, dark);
  assert.ok(colours[2], 'production text token is loaded');
  assert.notEqual(colours[0], colours[1], 'production text colour changes between themes');
}

async function touchDrag(page, startPoint, endPoint) {
  var session = await page.context().newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', {
    type:'touchStart',
    touchPoints:[{x:startPoint.x,y:startPoint.y,id:1}]
  });
  await session.send('Input.dispatchTouchEvent', {
    type:'touchMove',
    touchPoints:[{x:endPoint.x,y:endPoint.y,id:1}]
  });
  await session.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
  await session.detach();
}

test('triangle and circle geometry support keyboard controls and mobile touch dragging in both themes', async function (t) {
  var desktop = await start(t, { viewport:{width:900,height:800} });
  for (var dark of [false,true]) {
    await setTheme(desktop, dark);
    var triangle = await desktop.evaluate(function () {
      return window.preview({kind:'geometry',points:[[10,10],[70,10],[10,70]]});
    });
    assert.match(triangle.label,/triangle/i);
    var triangleOutput = desktop.locator('main output');
    var beforeArea = await triangleOutput.textContent();
    var coordinate = desktop.getByLabel('Ax');
    await coordinate.focus();
    await coordinate.press('ArrowRight');
    assert.notEqual(await triangleOutput.textContent(),beforeArea,'triangle slider responds to keyboard');

    await desktop.evaluate(function () { return window.preview({kind:'geometry',radius:20}); });
    var radius = desktop.getByRole('slider',{name:'Radius'});
    var circleOutput = desktop.locator('main output');
    var beforeRadius = await circleOutput.textContent();
    await radius.focus();
    await radius.press('ArrowRight');
    assert.notEqual(await circleOutput.textContent(),beforeRadius,'circle slider responds to keyboard');
  }

  var mobile = await start(t, { viewport:{width:390,height:844},hasTouch:true,isMobile:true });
  for (var themeDark of [false,true]) {
    await setTheme(mobile, themeDark);
    await mobile.evaluate(function () {
      return window.preview({kind:'geometry',points:[[10,10],[70,10],[10,70]]});
    });
    var triangleCanvas = mobile.locator('main canvas');
    await triangleCanvas.waitFor();
    var triangleState = await triangleCanvas.evaluate(function (canvas) {
      var box = canvas.getBoundingClientRect();
      return { left:box.left,top:box.top,width:box.width,height:box.height,
        before:canvas.parentElement.querySelector('output').textContent };
    });
    var triangleStart = {x:triangleState.left + triangleState.width * (20/120), y:triangleState.top + triangleState.height * (100/120)};
    await touchDrag(mobile,triangleStart,{x:triangleStart.x+24,y:triangleStart.y-8});
    await mobile.waitForFunction(function (before) {
      return document.querySelector('main output').textContent !== before;
    },triangleState.before);
    assert.notEqual(await mobile.locator('main output').textContent(),triangleState.before,'touch drag changes triangle measurements');

    await mobile.evaluate(function () { return window.preview({kind:'geometry',radius:20}); });
    var circleCanvas = mobile.locator('main canvas');
    var circleState = await circleCanvas.evaluate(function (canvas) {
      var box = canvas.getBoundingClientRect();
      return {left:box.left,top:box.top,width:box.width,height:box.height,
        before:canvas.parentElement.querySelector('output').textContent};
    });
    var circleStart = {x:circleState.left+circleState.width*(280/480),y:circleState.top+circleState.height/2};
    await touchDrag(mobile,circleStart,{x:circleStart.x+22,y:circleStart.y});
    await mobile.waitForFunction(function (before) {
      return document.querySelector('main output').textContent !== before;
    },circleState.before);
    assert.notEqual(await mobile.locator('main output').textContent(),circleState.before,'touch drag changes circle measurements');
  }
});

test('TEI translations and notes remain keyboard operable', async function (t) {
  var page = await start(t);
  for (var dark of [false,true]) {
    await setTheme(page, dark);
    await page.evaluate(function () {
      return window.preview({kind:'text',tei:'<body><p><app><lem>word</lem><rdg wit="A">variant</rdg></app><seg type="translation" xml:lang="fr">mot</seg><note>Editorial note</note></p></body>'});
    });
    var translation = page.getByRole('button',{name:'Hide translations'});
    await translation.focus();
    await translation.press('Enter');
    await page.getByRole('button',{name:'Show translations'}).waitFor();
    var summary = page.getByText('Notes and variants (2)',{exact:true});
    await summary.focus();
    await summary.press('Enter');
    assert.equal(await page.locator('main details').evaluate(function (details) { return details.open; }),true);
    assert.ok((await page.locator('main').textContent()).includes('Editorial note'));
  }
});

test('sequence alignment is keyboard focusable and contains horizontal overflow', async function (t) {
  var page = await start(t,{viewport:{width:390,height:800}});
  for (var dark of [false,true]) {
    await setTheme(page, dark);
    await page.evaluate(function () {
      return window.preview({kind:'sequence',rows:[
        {name:'Reference',sequence:'ACGT'.repeat(80)},
        {name:'Sample',sequence:'ACGA'.repeat(80)}
      ]});
    });
    var pre = page.locator('main pre');
    await pre.focus();
    assert.equal(await pre.evaluate(function (element) { return document.activeElement === element; }),true);
    var dimensions = await pre.evaluate(function (element) {
      var parent = element.parentElement.getBoundingClientRect();
      var box = element.getBoundingClientRect();
      return {scrollWidth:element.scrollWidth,clientWidth:element.clientWidth,left:element.scrollLeft,
        width:box.width,parentWidth:parent.width};
    });
    assert.ok(dimensions.scrollWidth > dimensions.clientWidth,'alignment can scroll horizontally');
    assert.ok(dimensions.width <= dimensions.parentWidth + 1,'alignment stays within its container');
    for (var keyIndex = 0; keyIndex < 12; keyIndex++) await pre.press('ArrowRight');
    assert.ok(await pre.evaluate(function (element) { return element.scrollLeft > 0; }),'keyboard moves the horizontal scroll position');
  }
});
