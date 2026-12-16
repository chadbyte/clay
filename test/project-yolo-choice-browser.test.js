var test = require('node:test');
var assert = require('node:assert/strict');
var cp = require('node:child_process');
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var chromium = require('playwright').chromium;

test('YOLO choices distinguish one chat from the persisted project default', { timeout: 50000 }, async function (t) {
  var home = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-yolo-choice-'));
  var child = cp.fork(path.join(__dirname, 'fixtures/pane-reuse-server.cjs'), [], {
    env: Object.assign({}, process.env, {
      HOME: home, TMPDIR: home, CLAY_HOME: path.join(home, '.clay'),
      CLAY_CONFIG: path.join(home, '.clay', 'daemon.json'), CLAY_PANE_HIDE_BENCHMARK: '1',
    }),
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  var closed = new Promise(function (resolve) { child.once('close', resolve); });
  t.after(async function () {
    child.kill('SIGTERM');
    await closed;
    fs.rmSync(home, { recursive: true, force: true });
  });
  child.stdout.resume();
  child.stderr.resume();
  var info = await new Promise(function (resolve, reject) {
    child.once('message', resolve);
    child.once('error', reject);
    child.once('exit', function (code) { reject(new Error('Fixture exited with code ' + code)); });
  });
  var browser = await chromium.launch();
  t.after(function () { return browser.close(); });
  var origin = 'http://127.0.0.1:' + info.port;
  var lowContrast = [];

  async function openProject(theme) {
    var context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    await require('./fixtures/offline-cdn-routes.cjs').install(context);
    var page = await context.newPage();
    page.setDefaultTimeout(5000);
    await require('./fixtures/source-module-runtime.cjs').install(page);
    await page.route(/\/pane-assets\/style-[^/]+\.css(?:\?.*)?$/, function (route) {
      var url = new URL(route.request().url());
      var style = url.pathname.replace(/pane-assets\/[^/]+$/, 'style.css');
      return route.fulfill({ contentType: 'text/css', body: '@import url(' + JSON.stringify(style) + ');' });
    });
    await page.goto(origin + '/fixture/login');
    var appearance = await page.request.put(origin + '/api/user/appearance', {
      headers: { 'X-Clay-Settings': '1' }, data: { mode: theme, theme: 'clay-' + theme },
    });
    assert.equal(appearance.status(), 200);
    await page.reload();
    await page.locator('html.' + theme + '-theme').waitFor();
    await page.waitForFunction(async function () {
      var store = (await import('/p/reuse/modules/store.js')).store;
      return store.get('connected') && store.get('projectSplitViewHydrated') &&
        store.get('sessionFoldersSlug') === 'reuse';
    });
    return page;
  }

  function sessionControl(page, id) {
    return page.locator('#split-host .split-pane:not(.split-pane-cached)[data-session-id="' + id + '"]')
      .getByRole('group', { name: 'Driver session permission mode' });
  }

  function mode(control, name) {
    return control.getByRole('button', { name: name + ' permissions', exact: true });
  }

  function choiceDialog(page) {
    return page.getByRole('dialog').or(page.getByRole('alertdialog')).filter({
      has: page.getByRole('button', { name: 'This chat only', exact: true }),
    });
  }

  async function openSession(page, id) {
    await page.locator('#session-list .session-item[data-session-id="' + id + '"] .session-item-title').first().click();
    var control = sessionControl(page, id);
    await mode(control, 'Ask').and(page.locator(':enabled')).waitFor();
    return control;
  }

  async function expectMode(page, control, name) {
    var selected = mode(control, name);
    var other = mode(control, name === 'Ask' ? 'YOLO' : 'Ask');
    await selected.and(page.locator('[aria-pressed="true"]:enabled')).waitFor();
    await other.and(page.locator('[aria-pressed="false"]:enabled')).waitFor();
    // Compare resting styles so hover cannot masquerade as selection.
    await page.mouse.move(1, 1);
    var contrast = await control.evaluate(function (element) {
      var canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      var context = canvas.getContext('2d', { willReadFrequently: true });
      function rgba(color) {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        return Array.from(context.getImageData(0, 0, 1, 1).data);
      }
      function over(background, foreground) {
        var alpha = foreground[3] / 255;
        return background.map(function (value, index) {
          return foreground[index] * alpha + value * (1 - alpha);
        });
      }
      function luminance(rgb) {
        var linear = rgb.map(function (value) {
          var srgb = value / 255;
          return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
      }
      function ratio(first, second) {
        var a = luminance(first), b = luminance(second);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      }
      function appearance(button) {
        var layers = [];
        for (var node = button; node; node = node.parentElement) {
          var fill = rgba(getComputedStyle(node).backgroundColor);
          layers.push(fill);
          if (fill[3] === 255) break;
        }
        if (layers[layers.length - 1][3] !== 255) throw new Error('Missing opaque permission control backing');
        var background = layers.reduceRight(over, [0, 0, 0]);
        var foreground = over(background, rgba(getComputedStyle(button.querySelector('.permission-label')).color));
        return { background: background, textContrast: ratio(foreground, background) };
      }
      var on = appearance(element.querySelector('[aria-pressed="true"]'));
      var off = appearance(element.querySelector('[data-permission-mode="default"][aria-pressed="false"], [data-permission-mode="bypassPermissions"][aria-pressed="false"]'));
      return { selected: on.textContrast, unselected: off.textContrast, surfaces: ratio(on.background, off.background) };
    });
    if (contrast.selected < 4.5 || contrast.unselected < 4.5 || contrast.surfaces < 3) {
      var theme = await page.locator('html.light-theme').count() ? 'light' : 'dark';
      lowContrast.push({ theme: theme, mode: name, contrast: contrast });
    }
  }

  async function createChat(page) {
    var sidebar = page.locator('#session-list');
    var ids = await sidebar.locator('.session-item[data-session-id]').evaluateAll(function (items) {
      return items.map(function (item) { return item.dataset.sessionId; });
    });
    await sidebar.getByRole('button', { name: 'New session', exact: true }).click();
    await sidebar.locator('.session-create-submit').click();
    var newId = await page.waitForFunction(function (known) {
      var pane = document.querySelector('#split-host .split-pane:not(.split-pane-cached)[data-session-id]');
      return pane && !known.includes(pane.dataset.sessionId) && pane.dataset.sessionId;
    }, ids);
    var control = sessionControl(page, await newId.jsonValue());
    await mode(control, 'Ask').and(page.locator(':enabled')).waitFor();
    return control;
  }

  var page = await openProject('light');
  var response = await page.request.get(origin + '/fixture/state');
  assert.equal(response.status(), 200);
  var data = await response.json();
  var sessionId = data.standaloneId;
  var control = await openSession(page, sessionId);
  var dialog = choiceDialog(page);
  await expectMode(page, control, 'Ask');

  await mode(control, 'YOLO').click();
  await dialog.waitFor();
  await dialog.getByText(/shared chats/i).waitFor();
  assert.equal(await mode(control, 'Ask').getAttribute('aria-pressed'), 'true');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await expectMode(page, control, 'Ask');

  await mode(control, 'YOLO').click();
  await dialog.getByRole('button', { name: 'This chat only', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await expectMode(page, control, 'YOLO');
  await expectMode(page, await createChat(page), 'Ask');

  control = await openSession(page, sessionId);
  await mode(control, 'Ask').click();
  await expectMode(page, control, 'Ask');
  await mode(control, 'YOLO').click();
  var remember = dialog.getByRole('checkbox', { name: /don['’]t ask me again/i });
  await remember.waitFor();
  assert.equal(await remember.isChecked(), false);
  await remember.check();
  await dialog.getByRole('button', { name: 'Use for new chats', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await expectMode(page, control, 'YOLO');

  // A fresh browser context has neither the first tab's store nor browser storage.
  await page.context().close();
  page = await openProject('dark');
  await expectMode(page, await createChat(page), 'YOLO');
  control = await openSession(page, data.otherIds[0]);
  await expectMode(page, control, 'Ask');
  await mode(control, 'YOLO').click();
  await expectMode(page, control, 'YOLO');
  await choiceDialog(page).waitFor({ state: 'hidden' });

  await page.locator('#title-bar-project-dropdown').click();
  await page.getByRole('menuitem', { name: 'Project Settings', exact: true }).click();
  var general = page.locator('#project-settings [data-section="profile"]');
  await general.getByRole('heading', { name: 'General', exact: true }).waitFor();
  var permissions = general.locator('#ps-chat-permissions');
  var select = permissions.locator('#ps-chat-mode');
  var picker = permissions.locator('#ps-chat-mode + .settings-picker .settings-picker-trigger');
  var askAgain = permissions.getByRole('checkbox', { name: /ask whether to use yolo/i });
  var saved = permissions.getByRole('status').getByText('Saved', { exact: true });
  await picker.and(page.locator(':enabled')).waitFor();
  assert.equal(await select.inputValue(), 'bypassPermissions');
  assert.equal(await askAgain.isChecked(), false);

  await picker.click();
  await permissions.getByRole('option', { name: 'Ask', exact: true }).click();
  await saved.waitFor();
  assert.equal(await select.inputValue(), 'default');
  await askAgain.check();
  await saved.waitFor();
  assert.equal(await askAgain.isChecked(), true);
  await page.getByRole('button', { name: 'Close settings', exact: true }).click();

  control = await createChat(page);
  await expectMode(page, control, 'Ask');
  await mode(control, 'YOLO').click();
  dialog = choiceDialog(page);
  await dialog.waitFor();
  assert.equal(await mode(control, 'Ask').getAttribute('aria-pressed'), 'true');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await expectMode(page, control, 'Ask');
  await mode(control, 'YOLO').click();
  await dialog.getByRole('checkbox', { name: /don['’]t ask me again/i }).check();
  await dialog.getByRole('button', { name: 'Use for new chats', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await expectMode(page, control, 'YOLO');

  // Exercise the personal menu for a member whose UI cannot open Project Settings.
  await page.evaluate(async function () {
    var store = (await import('/p/reuse/modules/store.js')).store;
    store.set({ permissions: Object.assign({}, store.get('permissions'), { projectSettings: false }) });
  });
  await page.locator('#title-bar-project-dropdown').click();
  await page.getByRole('menuitem', { name: 'My chat permissions', exact: true }).click();
  var personal = page.locator('dialog.my-chat-permissions[open]');
  var personalMode = personal.locator('select');
  var personalPrompt = personal.getByRole('checkbox');
  var personalSaved = personal.getByText('Saved', { exact: true });
  await personalMode.and(page.locator(':enabled')).waitFor();
  assert.equal(await personalMode.inputValue(), 'bypassPermissions');
  assert.equal(await personalPrompt.isChecked(), false);

  await personalMode.selectOption('default');
  await personalSaved.waitFor();
  assert.equal(await personalMode.inputValue(), 'default');
  await personalPrompt.check();
  await personalSaved.waitFor();
  assert.equal(await personalPrompt.isChecked(), true);
  await personal.getByRole('button', { name: 'Close', exact: true }).click();
  await personal.waitFor({ state: 'hidden' });

  control = await createChat(page);
  await expectMode(page, control, 'Ask');
  await mode(control, 'YOLO').click();
  await dialog.waitFor();
  assert.equal(await mode(control, 'Ask').getAttribute('aria-pressed'), 'true');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await expectMode(page, control, 'Ask');
  assert.deepEqual(lowContrast, [], 'mode labels need 4.5:1 contrast and segment surfaces need 3:1');
});
