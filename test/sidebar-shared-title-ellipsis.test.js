var test = require("node:test");
var assert = require("node:assert/strict");
var path = require("node:path");

function loadPlaywright() {
  try { return require("playwright"); } catch (error) { return null; }
}

test("a long title after the shared icon is cut with its own ellipsis", async function (t) {
  var playwright = loadPlaywright();
  if (!playwright) { t.skip("Playwright is not installed"); return; }
  var browser;
  try { browser = await playwright.chromium.launch(); } catch (error) { t.skip("Chromium is not available: " + error.message); return; }
  t.after(async function () { await browser.close(); });

  var page = await browser.newPage({ viewport: { width: 280, height: 180 } });
  await page.setContent('<div class="session-item" data-session-id="1">' +
    '<span class="session-item-text">' +
      '<span class="session-shared-icon"><svg viewBox="0 0 12 12"></svg></span>' +
      '<span class="session-item-title">A deliberately long shared session title that has to be cut</span>' +
    '</span>' +
  '</div>');
  await page.addStyleTag({ path: path.join(__dirname, "../lib/public/css/sidebar.css") });
  await page.addStyleTag({ path: path.join(__dirname, "../lib/public/css/admin.css") });

  function measure() {
    var text = document.querySelector(".session-item-text");
    var title = document.querySelector(".session-item-title");
    return {
      textRight: text.getBoundingClientRect().right,
      titleLeft: title.getBoundingClientRect().left,
      titleRight: title.getBoundingClientRect().right,
      iconRight: document.querySelector(".session-shared-icon").getBoundingClientRect().right,
      clientWidth: title.clientWidth,
      scrollWidth: title.scrollWidth,
      textOverflow: getComputedStyle(title).textOverflow,
    };
  }

  // An inline-block that overflows behind the icon is replaced whole by the
  // row's ellipsis, so the title must be cut inside the row instead.
  var resting = await page.evaluate(measure);
  assert.ok(resting.titleLeft >= resting.iconRight);
  assert.ok(resting.titleRight <= resting.textRight + 0.5, "title overflows the row: " + JSON.stringify(resting));
  assert.ok(resting.clientWidth > 0 && resting.clientWidth < resting.scrollWidth);
  assert.equal(resting.textOverflow, "ellipsis");

  // The hover marquee still slides the whole title.
  await page.evaluate(function () { document.querySelector(".session-item").classList.add("session-title-marquee"); });
  var running = await page.evaluate(measure);
  assert.equal(running.clientWidth, running.scrollWidth);
  assert.equal(running.textOverflow, "clip");
});
