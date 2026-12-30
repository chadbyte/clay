import { store } from './store.js';
import { renderA2uiBlocks } from './a2ui-chat.js';
import { renderWireframeBlocks } from './wireframe-chat.js';

import { languages, hostLimits } from './answer-registry/catalog.js';
export { answerCapabilities } from './answer-registry/catalog.js';

var dedicated = {
  'clay-a2ui': renderA2uiBlocks,
  'clay-sketch': renderWireframeBlocks,
  mermaid: function (root, diagrams) { diagrams(root); }
};

function renderer(code) {
  for (var name of code.classList) {
    if (name.startsWith('language-') && languages.has(name.slice(9))) return languages.get(name.slice(9));
  }
}

export function isRenderedCode(code) {
  return !!renderer(code);
}

export function renderAnswerBlocks(root, diagrams) {
  if (store.get('replayingHistory')) return;
  var groups = new Map();
  var previews = [];
  root.querySelectorAll('pre > code[class*="language-"]').forEach(function (code) {
    var entry = renderer(code);
    if (!entry) return;
    if (entry.lazy) {
      if (!code.parentElement.dataset.answer) previews.push({ code: code, entry: entry });
      return;
    }
    if (!groups.has(entry)) groups.set(entry, []);
    groups.get(entry).push(code);
  });
  groups.forEach(function (codes, entry) {
    try {
      dedicated[entry.id](root, diagrams);
    } catch (error) {
      // Dedicated renderers retain their own source when enhancement fails.
      codes.forEach(function (code) { code.parentElement?.classList.add('preview-unavailable'); });
    }
  });
  if (previews.length) restore(previews, answerContext());
}

// Feed long history pages incrementally. Keep only DOM references until a
// slot opens, so saved replies do not exhaust the live render queue.
function restore(previews, identity) {
  var next = 0;
  async function drain() {
    while (next < previews.length) {
      if (store.get('replayingHistory') || !sameAnswerContext(identity)) return;
      var item = previews[next++];
      if (item.code.isConnected) await mount(item.code, item.entry);
    }
  }
  for (var i = 0; i < hostLimits.concurrency && next < previews.length; i++) drain();
}

export function sameAnswerContext(identity) {
  return answerContext().every(function (value, i) { return value === identity[i]; });
}

export function answerContext() {
  return [store.get('activeSessionId'), store.get('myUserId'), store.get('currentSlug'), store.get('sessionOriginId'),
    store.get('projectSplitViewSocketGeneration'), store.get('panePendingBinding') || store.get('paneCommittedBinding')];
}

async function mount(code, entry) {
  var pre = code.parentElement;
  var row = pre.closest('.msg-assistant');
  if (!row || pre.dataset.answer || pre.closest('.msg-user, .tool-block, .tool-result, .tool-result-block, .tool-item, blockquote')) return;
  if (row.querySelectorAll('pre[data-answer]').length >= hostLimits.perMessage) return;
  pre.dataset.answer = 'loading';
  var source = code.textContent;
  var identity = answerContext();
  function current() {
    return pre.isConnected && code.textContent === source && pre.closest('.msg-assistant') === row && sameAnswerContext(identity);
  }
  try {
    var api = await import('./answer-view.js');
    var view = await api.buildAnswerView(entry, source, true, current);
    if (!current()) {
      view.disposePreview();
      delete pre.dataset.answer;
      return;
    }
    var details = document.createElement('details');
    details.appendChild(api.node('summary', 'Response source'));
    pre.dataset.answer = 'done';
    pre.replaceWith(view);
    details.appendChild(pre);
    view.appendChild(details);
  } catch (error) {
    if (!current()) { delete pre.dataset.answer; return; }
    pre.dataset.answer = 'unavailable';
    var status = document.createElement('p');
    status.textContent = 'Preview unavailable. Showing the original source.';
    pre.before(status);
  }
}

// The isolated surface sends only a case index or bounded numeric values.
export async function boundView(view, index, previous, current, originalJson, select) {
  var bindings = await import('./answer-bindings.js');
  var items;
  if (view.inputs || view.parameter !== undefined) items = bindings.parameterItems(view, index);
  else {
    if (!Number.isInteger(index) || index < 0 || index >= view.cases.length) throw new Error('Unknown selection');
    items = bindings.boundItems(view.language, view.cases[index].spec);
  }
  if (current && !current()) return [];
  var api = await import('./answer-view.js');
  var updates = [];
  var next = await Promise.all(items.map(async function (item, i) {
    var entry = languages.get(item.language);
    if (!entry?.bound) throw new Error('Unknown bound renderer');
    var source;
    if (originalJson && item.language === 'clay-specialised' && item.spec.kind === 'json') {
      source = originalJson(item.spec);
    } else source = entry.schema.format === 'json' ? JSON.stringify(item.spec) : item.spec.source;
    var old = previous && previous[i];
    var hasReadings = (item.language === 'clay-plot' && item.spec.kind === 'function') ||
      (item.language === 'vega-lite' && ['line', 'area'].includes(item.spec.mark));
    var readingsTemplate = hasReadings && (view.inputs || view.parameter !== undefined) ? JSON.stringify(view.spec) : null;
    var sameReadings = readingsTemplate !== null && old?.readingsOwner === view && old.readingsTemplate === readingsTemplate;
    if (old && old.language === item.language && old.source === source && (!hasReadings || sameReadings)) return old;
    try {
      var onSelect = select && i === view.selectFrom && entry.selection ? function (index) {
        select(i, element, index);
      } : undefined;
      var parameters = !!view.inputs || view.parameter !== undefined;
      var original = parameters && (view.language === 'clay-group' ? view.spec.views[i].spec : view.spec);
      // Only numeric slots in the same validated parameter template can
      // change. Case switches and unrelated previews still build fresh views.
      if (original && old?.template === original && old.element.updateBoundParameters &&
          source.length <= entry.constraints.characters) {
        updates.push(function () {
          try {
            if (old.element.updateBoundParameters?.(source, item.spec)) {
              old.source = source;
              return;
            }
          } catch (error) {
            old.element.disposePreview?.();
          }
          next[i] = { element: api.node('p', 'Preview unavailable. Check the response source.') };
        });
        return old;
      }
      var boundRadius = item.language === 'clay-academic' && item.spec.kind === 'geometry' &&
        !!original && typeof original.radius === 'object' && original.radius !== null;
      var element = await api.buildAnswerView(entry, source, true, current, onSelect, parameters, boundRadius);
      var slot = { language: item.language, source: source, element: element };
      if (element.updateBoundParameters) slot.template = original;
      if (hasReadings) retainReadingsDisclosure(slot, old, view, readingsTemplate, sameReadings, current);
      return slot;
    } catch (error) {
      return { element: api.node('p', 'Preview unavailable. Check the response source.') };
    }
  }));
  // A slower sibling may finish after a newer slider event. Never apply
  // that obsolete value to a preview still on screen.
  if (updates.length && (!current || current())) updates.forEach(function (update) { update(); });
  return next;
}

// Disclosure state belongs to this live validated parameter template, never
// to saved source, another view, or an independently selected case.
function retainReadingsDisclosure(slot, old, view, template, sameTemplate, current) {
  slot.readingsOwner = view;
  slot.readingsTemplate = template;
  if (!sameTemplate || (current && !current())) return;
  var selector = 'details .answer-table table';
  var before = old.element.querySelector(selector)?.closest('details');
  var after = slot.element.querySelector(selector)?.closest('details');
  if (before && after) after.open = before.open;
}
