import '@a2ui/lit';
import { numericValue, caseIndex } from './view-contract.mjs';
import { MessageProcessor } from '@a2ui/web_core';
import { injectBasicCatalogStyles } from '@a2ui/web_core/catalogs/basic/v1';
import { validateResponse } from './contract.mjs';
import { explorationCatalog } from './catalog.mjs';

// Match the range input used by the basic catalogue before any subscriber reads the model.
function alignSliders(doc) {
  if (!doc.view || (!doc.view.inputs && doc.view.parameter === undefined)) return;
  var surface = doc.messages[0].createSurface;
  var inputs = doc.view.inputs || [doc.view];
  inputs.forEach(function (input) {
    var control = surface.components.find(function (item) {
      return item.component === 'Slider' && item.value?.['@path'] === input.path;
    });
    if (!control) return;
    var key = input.path.slice(1);
    var range = document.createElement('input');
    range.type = 'range';
    range.min = String(control.min);
    range.max = String(control.max);
    if (control.steps > 0) range.step = String((control.max - control.min) / control.steps);
    range.value = String(surface.dataModel[key]);
    surface.dataModel[key] = range.valueAsNumber;
  });
}

// This document has an opaque origin, no network access, and no host capabilities.
window.addEventListener('message', function initialize(event) {
  if (event.source !== parent || event.data !== 'clay-a2ui-init' || !event.ports[0]) return;
  window.removeEventListener('message', initialize);
  var port = event.ports[0];
  var receiveSelection;
  var started = false;
  var failed = false;
  function fail(error) {
    if (failed) return;
    failed = true;
    document.getElementById('surface').replaceChildren();
    port.postMessage({ type: 'error' });
  }
  port.onmessage = function (message) {
    if (message.data && message.data.type === 'theme') { document.documentElement.className = message.data.dark ? 'a2ui-dark' : 'a2ui-light'; return; }
    if (started) {
      if (!failed && message.data?.type === 'select') receiveSelection?.(message.data.index);
      return;
    }
    started = true;
    try {
      var doc = validateResponse(message.data.source);
      alignSliders(doc);
      document.documentElement.className = message.data.dark ? 'a2ui-dark' : 'a2ui-light';
      injectBasicCatalogStyles();
      var processor = new MessageProcessor([explorationCatalog], fail, { outboundListener: fail, errorHandler: fail });
      processor.onSurfaceCreated(function (surface) {
        if (doc.view?.selectFrom !== undefined) {
          receiveSelection = function (index) {
            if (!Number.isInteger(index) || index < 0 || index >= doc.view.cases.length) return;
            var value = doc.view.cases[index].value;
            if (surface.dataModel.get(doc.view.path)?.[0] !== value) surface.dataModel.set(doc.view.path, [value]);
          };
        }
        if (doc.view && doc.view.tabs !== undefined) {
          // A parent tab can remove and recreate the selected Tabs without a click inside it.
          var root = document.getElementById('surface');
          var previous;
          var observer = new MutationObserver(function () {
            var tabs = Array.from(root.querySelectorAll('a2ui-tabs')).find(function (element) {
              return element.node?.componentId === doc.view.tabs;
            });
            var index = tabs ? caseIndex(doc.view.cases, tabs.activeIndex) : null;
            if (index === previous) return;
            previous = index;
            port.postMessage({ type: 'view', index: index });
          });
          observer.observe(root, { childList: true, subtree: true, attributeFilter: ['aria-selected'] });
        } else if (doc.view) {
          var paths = doc.view.inputs ? doc.view.inputs.map(function (input) { return input.path; }) : [doc.view.path];
          var publish = function () {
            if (doc.view.inputs) {
              var values = paths.map(function (path) { return numericValue(surface.dataModel.get(path)); });
              port.postMessage({ type: 'view', index: values.includes(null) ? null : values });
              return;
            }
            var selected = surface.dataModel.get(doc.view.path);
            if (Array.isArray(selected)) selected = selected[0];
            var index = doc.view.parameter !== undefined ? numericValue(selected) : caseIndex(doc.view.cases, selected);
            port.postMessage({ type: 'view', index: index });
          };
          paths.forEach(function (path) { surface.dataModel.subscribe(path, publish); });
          requestAnimationFrame(publish);
        }
        var element = document.createElement('a2ui-surface');
        element.surface = surface;
        document.getElementById('surface').appendChild(element);
      });
      var errors = processor.processMessagesWithErrors(doc.messages);
      if (errors.length || failed) { fail(); return; }
      var lastHeight = 0;
      var observer = new ResizeObserver(function () {
        var height = Math.ceil(document.getElementById('surface').getBoundingClientRect().height + 24);
        if (height !== lastHeight) { lastHeight = height; port.postMessage({ type: 'height', height: height }); }
      });
      observer.observe(document.getElementById('surface'));
      window.addEventListener('error', fail);
      window.addEventListener('unhandledrejection', fail);
      requestAnimationFrame(function () {
        var element = document.querySelector('a2ui-surface');
        if (!element || !element.firstElementChild) { fail(); return; }
        if (!failed) port.postMessage({ type: 'ready' });
      });
    } catch (error) { fail(error); }
  };
  port.start();
});
