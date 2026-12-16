// A packaged app owns its own store. Wait for its authenticated UI instead
// of importing a second copy of the source module.
module.exports = async function ready(page, built) {
  if (built) {
    await page.waitForFunction(function () {
      return performance.getEntriesByType('resource').some(function (entry) {
        return /\/pane-assets\/app-[^/]+\.js$/.test(entry.name);
      });
    });
    await page.locator('#server-settings-btn').waitFor({ state: 'visible' });
    return;
  }
  await page.waitForFunction(async function () {
    var store = (await import('./modules/store.js')).store;
    return store.get('connected') && store.get('myUserId');
  });
};
