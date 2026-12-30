import { inspectJson } from './answer-json-source.js';
import { languages as answerLanguages } from './answer-registry/catalog.js';
import { store } from './store.js';
import { loadA2uiDocument } from './a2ui-document.js';

// Live frame ports are resources, not persisted UI preferences.
var frames = new Map();
var cleanupObserver;
var nearby;
function loadNearby(entries) {
  entries.forEach(function (entry) {
    if (entry.isIntersecting) frames.get(entry.target)?.start?.();
  });
}
function eligible(pre) {
  return pre && pre.closest('.msg-assistant') && !pre.closest('.tool-block, .tool-result, .tool-result-block, .tool-item, .msg-user, blockquote');
}
export function prepareA2uiBlocks(root) {
  root.querySelectorAll('pre code.language-clay-a2ui').forEach(function (code) {
    var pre = code.parentElement;
    if (!eligible(pre) || pre.dataset.a2uiProcessed || pre.hidden) return;
    var pending = document.createElement('p');
    pending.className = 'a2ui-pending';
    pending.setAttribute('role', 'status');
    pending.textContent = 'Preparing interactive view…';
    pre.before(pending);
    pre.hidden = true;
  });
}
function revealSource(pre) {
  var pending = pre.previousElementSibling;
  if (pending && pending.classList.contains('a2ui-pending')) pending.remove();
  pre.hidden = false;
}
function unavailable(pre) {
  revealSource(pre);
  pre.dataset.a2uiProcessed = 'true';
  var card = document.createElement('section');
  card.className = 'a2ui-card';
  var status = document.createElement('p');
  status.className = 'a2ui-status';
  status.setAttribute('role', 'status');
  status.textContent = 'Interactive view incomplete or unavailable. Response source is available below.';
  var details = document.createElement('details');
  var label = document.createElement('summary');
  label.textContent = 'Response source';
  details.appendChild(label);
  card.appendChild(status); card.appendChild(details);
  pre.replaceWith(card); details.appendChild(pre);
}
function cleanup() {
  frames.forEach(function (resource, card) {
    if (card.isConnected) {
      if (resource.start) return;
      var dark = !document.documentElement.classList.contains('light-theme');
      if (resource.dark !== dark) { resource.dark = dark; resource.port.postMessage({ type: 'theme', dark: dark }); }
      return;
    }
    nearby?.unobserve(card);
    clearTimeout(resource.timer); resource.port.close(); frames.delete(card);
  });
  if (!frames.size && cleanupObserver) { cleanupObserver.disconnect(); cleanupObserver = null; }
}
function mount(pre, source, doc, sources) {
  var card = document.createElement('section');
  card.className = 'a2ui-card';
  card.setAttribute('aria-label', doc.title);
  var title = document.createElement('strong'); title.textContent = doc.title; card.appendChild(title);
  var summary = document.createElement('p'); summary.textContent = doc.summary; card.appendChild(summary);
  var status = document.createElement('p'); status.className = 'a2ui-status'; status.setAttribute('role', 'status');
  status.textContent = 'Loading interactive exploration…';
  var frame = document.createElement('iframe');
  frame.title = doc.title; frame.setAttribute('sandbox', 'allow-scripts'); frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('allow', "camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'");
  frame.className = 'a2ui-frame';
  var details = document.createElement('details');
  var label = document.createElement('summary'); label.textContent = 'Response source'; details.appendChild(label);
  card.appendChild(frame); card.appendChild(status); card.appendChild(details);
  pre.replaceWith(card); details.appendChild(pre);
  var channel = new MessageChannel();
  var output = document.createElement('div');
  var revision = 0, scheduled = 0, slots = [], selection;
  if (doc.view) {
    // Keep controls out of the hit test until the frame above has its initial size.
    output.style.visibility = 'hidden';
    frame.after(output);
  }
  async function updateView(index) {
    var ticket = ++revision;
    try {
      var registry = await import('./answer-renderers.js');
      var next = await registry.boundView(doc.view, index, slots, function () {
        return ticket === revision && card.isConnected;
      }, function (spec) {
        var range = sources.get(spec);
        if (!range) throw Error('Missing JSON view source');
        return source.slice(range[0], range[1]);
      }, function (position, element, index) {
        if (!card.isConnected || !frame.isConnected || slots[position]?.element !== element ||
            position !== doc.view.selectFrom || !Number.isInteger(index) ||
            index < 0 || index >= doc.view.cases.length) return;
        channel.port1.postMessage({ type: 'select', index: index });
      });
      if (ticket !== revision || !card.isConnected) {
        next.forEach(function (slot) {
          if (!slot.element.isConnected) slot.element.disposePreview?.();
        });
        return;
      }
      next.forEach(function (slot, i) {
        if (!slots[i]) output.appendChild(slot.element);
        else if (slot !== slots[i]) slots[i].element.replaceWith(slot.element);
      });
      slots.slice(next.length).forEach(function (slot) { slot.element.remove(); });
      slots = next;
      if (doc.view.selectFrom !== undefined) slots[doc.view.selectFrom]?.element.setSelection?.(index);
      status.textContent = 'Explore locally · No message sent · Choices reset when reopened';
    } catch (error) {
      if (ticket === revision) {
        selection = undefined;
        slots = [];
        output.replaceChildren();
        status.textContent = 'No preview available for this selection.';
      }
    }
  }
  function failed() {
    revision++;
    cancelAnimationFrame(scheduled);
    output.remove();
    clearTimeout(resource.timer); channel.port1.close(); frame.remove();
    status.textContent = 'Interactive view unavailable. The summary and response source are still available.';
  }
  var resource = { port: channel.port1, start: start };
  frames.set(card, resource);
  channel.port1.onmessage = function (event) {
    if (!card.isConnected) { cleanup(); return; }
    var data = event.data || {};
    if (data.type === 'error') failed();
    if (data.type === 'view' && doc.view) {
      if (data.index === null && (doc.view.tabs !== undefined || doc.view.inputs || doc.view.parameter !== undefined)) {
        revision++;
        cancelAnimationFrame(scheduled);
        selection = undefined;
        slots = [];
        output.replaceChildren();
        status.textContent = doc.view.tabs !== undefined ? 'Explore locally · No message sent · Choices reset when reopened' :
          'Enter a number between −1,000,000 and 1,000,000 to update the preview.';
        return;
      }
      if (doc.view.inputs) {
        if (!Array.isArray(data.index) || data.index.length !== doc.view.inputs.length ||
            !data.index.every(Number.isFinite)) return;
      } else if (!Number.isFinite(data.index)) return;
      var key = JSON.stringify(data.index);
      if (selection === key) return;
      selection = key;
      revision++;
      cancelAnimationFrame(scheduled);
      scheduled = requestAnimationFrame(function () {
        if (card.isConnected && frame.isConnected) updateView(data.index);
      });
    }
    if (data.type === 'ready') {
      clearTimeout(resource.timer);
      status.textContent = 'Explore locally · No message sent · Choices reset when reopened';
    }
    if (data.type === 'height' && Number.isFinite(data.height)) {
      frame.style.height = Math.min(900, Math.max(80, data.height)) + 'px';
      if (doc.view) output.style.visibility = '';
    }
  };
  frame.addEventListener('load', function () {
    if (!card.isConnected || !frame.dataset.prepared) return;
    delete frame.dataset.prepared;
    frame.contentWindow.postMessage('clay-a2ui-init', '*', [channel.port2]);
    var dark = !document.documentElement.classList.contains('light-theme');
    resource.dark = dark;
    channel.port1.postMessage({ source: source, dark: dark });
  });
  // Delay the sandbox runtime and its linked previews. Once mounted, keep
  // the frame alive so scrolling away never resets the reader's choices.
  function start() {
    if (!resource.start || !card.isConnected || !frame.isConnected) return;
    resource.start = null;
    nearby?.unobserve(card);
    resource.timer = setTimeout(failed, 15000);
    loadA2uiDocument().then(function (html) {
      if (!card.isConnected || !frame.isConnected || frames.get(card) !== resource) return;
      frame.dataset.prepared = 'true'; frame.srcdoc = html;
    }).catch(failed);
  }
  if (typeof IntersectionObserver === 'function') {
    if (!nearby) nearby = new IntersectionObserver(loadNearby, { root: document, rootMargin: '400px 0px', scrollMargin: '400px 0px' });
    nearby.observe(card);
    card.addEventListener('focusin', start, { once: true });
  } else start();
  if (!cleanupObserver) { cleanupObserver = new MutationObserver(cleanup); cleanupObserver.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] }); }
}
export function renderA2uiBlocks(root) {
  if (store.get('replayingHistory')) return;
  root.querySelectorAll('pre code.language-clay-a2ui').forEach(function (code) {
    var pre = code.parentElement;
    // Render assistant answers only, never tool output, files, or user quotations.
    if (!eligible(pre) || pre.dataset.a2uiProcessed) return;
    if (pre.closest('.msg-assistant').querySelectorAll('.a2ui-frame').length >= answerLanguages.get('clay-a2ui').constraints.perMessage) { unavailable(pre); return; }
    var source = code.textContent;
    if (source.length > answerLanguages.get('clay-a2ui').constraints.characters) { unavailable(pre); return; }
    var doc;
    var sources = new WeakMap();
    try {
      doc = JSON.parse(source);
      if (doc?.view) inspectJson(source,doc,{sources:sources});
    } catch (error) { unavailable(pre); return; }
    if (!doc || typeof doc.title !== 'string' || typeof doc.summary !== 'string' || doc.title.length > 120 || doc.summary.length > 2000) { unavailable(pre); return; }
    revealSource(pre);
    pre.dataset.a2uiProcessed = 'true';
    mount(pre, source, doc, sources);
  });
}
