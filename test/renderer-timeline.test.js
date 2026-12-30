var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('timeline date filters use inclusive overlap and reset to all events', async function (t) {
  var running = await fixture.start(0, { auth: true, mate: true });
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  await page.goto(running.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(async function () {
    window.registry = await import('/modules/answer-renderers.js');
    window.showTimeline = function () {
      var row = document.createElement('div'); row.className = 'msg-assistant';
      var pre = document.createElement('pre'), code = document.createElement('code');
      code.className = 'language-clay-timeline';
      code.textContent = JSON.stringify({ title: 'Study', events: [
        { label: 'Before boundary', start: '2026-05-01', end: '2026-05-10' },
        { label: 'Boundary day', start: '2026-05-10' },
        { label: 'After boundary', start: '2026-05-11' }
      ] });
      pre.append(code); row.append(pre); document.querySelector('main').replaceChildren(row); registry.renderAnswerBlocks(row);
    };
    showTimeline();
  });
  await page.locator('.answer-timeline li').nth(2).waitFor();
  await page.getByLabel('Start date').fill('2026-05-10');
  await page.getByLabel('End date').fill('2026-05-10');
  assert.deepEqual(await page.locator('.answer-timeline strong').allTextContents(), ['Before boundary', 'Boundary day']);
  await page.getByLabel('Start date').fill('2026-05-11');
  await page.getByLabel('End date').fill('2026-05-10');
  await page.getByRole('status').getByText('Start date must be on or before end date.').waitFor();
  assert.equal(await page.locator('.answer-timeline li').count(), 0);
  await page.getByLabel('Start date').fill('2026-05-20');
  await page.getByLabel('End date').fill('2026-05-21');
  await page.getByRole('status').getByText('No events match this date range.').waitFor();
  assert.equal(await page.locator('.answer-timeline li').count(), 0);
  await page.getByRole('button', { name: 'Reset date filter' }).click();
  assert.deepEqual(await page.locator('.answer-timeline strong').allTextContents(), ['Before boundary', 'Boundary day', 'After boundary']);
});
