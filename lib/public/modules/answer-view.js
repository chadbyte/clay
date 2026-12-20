import { reserve } from './answer-registry/resources.js';
import { renderWithinBudget } from './answer-budget.js';
import { store } from './store.js';
import { claimRightWorkbench, registerRightWorkbench, releaseRightWorkbench } from './right-workbench.js';

export function node(tag, text) {
  var el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  return el;
}

export function button(label, action) {
  var el = node('button', label);
  el.type = 'button';
  el.addEventListener('click', function (event) { event.stopPropagation(); action(event); });
  return el;
}

export function download(text, filename, type) {
  var link = node('a');
  link.href = URL.createObjectURL(new Blob([text], { type: type || 'text/plain;charset=utf-8' }));
  link.download = filename;
  link.click();
  setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
}

function closePanel() {
  var panel = document.getElementById('answer-view-panel');
  if (!panel) return;
  panel.remove();
  releaseRightWorkbench('answer-view');
}

registerRightWorkbench('answer-view', closePanel, 'answer-view-panel');
store.subscribe(function (current, old) {
  if (current.currentSlug !== old.currentSlug || current.myUserId !== old.myUserId ||
      current.activeSessionId !== old.activeSessionId || current.sessionOriginId !== old.sessionOriginId) closePanel();
});

// A synchronous move into the dialog keeps the same resource lifetime.
function createContent() {
  if (!customElements.get('clay-answer-content')) {
    customElements.define('clay-answer-content', class extends HTMLElement {
      disconnectedCallback() {
        queueMicrotask(function () {
          if (!this.isConnected) this.previewController?.abort();
        }.bind(this));
      }
    });
  }
  var content = node('clay-answer-content');
  content.className = 'answer-content';
  content.previewController = new AbortController();
  return content;
}

function expand(content, label, opener) {
  var dialog = node('dialog');
  dialog.className = 'answer-expanded';
  dialog.setAttribute('aria-label', label);
  var home = content.parentNode;
  var actions = node('div');
  actions.className = 'answer-actions';
  var full = button('Full screen', function () {
    var active = dialog.classList.toggle('answer-full');
    full.setAttribute('aria-pressed', String(active));
  });
  full.setAttribute('aria-pressed', 'false');
  actions.append(button('Close', function () { dialog.close(); }), full);
  home.insertBefore(dialog, content);
  dialog.appendChild(actions);
  // An ordinary insert reloads nested browsing contexts, losing WebGL state.
  if (dialog.moveBefore) dialog.moveBefore(content, null);
  else dialog.appendChild(content);
  dialog.addEventListener('close', function () {
    var live = dialog.querySelector(':scope > clay-answer-content');
    if (live && home.moveBefore && dialog.parentNode === home) home.moveBefore(live, dialog);
    else if (live) dialog.before(live);
    dialog.remove();
    opener.focus({ preventScroll: true });
  }, { once: true });
  dialog.showModal();
}

export async function buildAnswerView(entry, source, inline, current, selectItem, boundParameters, boundRadius) {
  var content = createContent();
  content.boundRadius = boundRadius;
  content.boundParameters = boundParameters;
  content.selectItem = selectItem;
  function overflow(old) {
    if (old !== content) return;
    // Detach the renderer so late callbacks cannot overwrite the fallback.
    if (view) delete view.updateBoundParameters;
    var fallback = createContent();
    var status = node('p', 'Preview limit reached. Showing the original source.');
    status.setAttribute('role', 'status');
    fallback.append(status, node('pre', source));
    old.replaceWith(fallback);
    content = fallback;
  }
  var label = await renderWithinBudget(entry, content, source, current, overflow);
  var view = node('section');
  view.className = 'answer-view';
  view.setAttribute('aria-label', label);
  var bar = node('div');
  bar.className = 'answer-actions';
  var opener = button('Expand', function () { expand(content, label, opener); });
  bar.append(node('strong', label), opener);
  if (inline && document.getElementById('main-panels') && window === window.top) {
    bar.append(button('Open in workbench', function () {
      if (!view.isConnected) return;
      closePanel();
      var panel = node('aside');
      panel.id = 'answer-view-panel';
      panel.setAttribute('aria-label', label);
      panel.appendChild(button('Close', closePanel));
      document.getElementById('main-panels').appendChild(panel);
      claimRightWorkbench('answer-view');
      buildAnswerView(entry, source, false, function () { return panel.isConnected; }).then(function (copy) {
        if (panel.isConnected) panel.appendChild(copy);
        else copy.disposePreview();
      }).catch(function () { panel.appendChild(node('p', 'Preview unavailable.')); });
    }));
  }
  var copySource = button('Copy source', async function () {
    try {
      await navigator.clipboard.writeText(source);
      copySource.textContent = 'Copied';
    } catch (error) { copySource.textContent = 'Copy failed'; }
    setTimeout(function () { copySource.textContent = 'Copy source'; }, 1800);
  });
  var reset = button('Reset', async function () {
    reset.disabled = true;
    try {
      var fresh = createContent();
      fresh.boundRadius = boundRadius;
      fresh.boundParameters = boundParameters;
      fresh.selectItem = selectItem;
      var resetSource = source;
      await renderWithinBudget(entry, fresh, resetSource, function () { return view.isConnected; }, overflow);
      if (view.isConnected && content.parentNode === view) {
        var update = updatesFor(fresh, resetSource.length);
        if (resetSource !== source && update) update(source, JSON.parse(source));
        content.replaceWith(fresh);
        content = fresh;
        if (update) view.updateBoundParameters = update;
        if (selectItem) view.setSelection(selectItem.selected);
      } else fresh.previewController.abort();
    } catch (error) {
      if (fresh && fresh !== content) fresh.previewController.abort();
      reset.textContent = 'Retry reset';
    }
    finally { reset.disabled = false; }
  });
  bar.append(reset, copySource);
  bar.append(button('Download source', function () { download(source, entry.filename); }));
  if (selectItem) {
    view.setSelection = function (index) {
      selectItem.selected = index;
      content.syncSelection?.(index);
      content.querySelectorAll('[data-answer-index]').forEach(function (item) {
        item.setAttribute('aria-pressed', String(Number(item.dataset.answerIndex) === index));
      });
    };
  }
  // Only the resolved source changes. Local edits belong to the live
  // preview and reset starts from the latest resolved values.
  function updatesFor(target, initialLength) {
    if (!target.updateBoundParameters && !target.updateBoundCad) return;
    var release;
    return function (nextSource, spec) {
      var signal = target.previewController.signal;
      if (signal.aborted) return false;
      if (target.updateBoundCad) {
        target.updateBoundCad(spec.parts);
      } else {
        // CAD reserves its own headroom. Other views retain the initial
        // reservation and charge any growth as numeric slots get longer.
        if (release) release();
        var extra = nextSource.length - initialLength;
        release = extra > 0 ? reserve(signal, extra * 2, 0) : null;
        target.updateBoundParameters(spec);
      }
      source = nextSource;
      return true;
    };
  }
  var update = updatesFor(content, source.length);
  if (update) view.updateBoundParameters = update;
  view.disposePreview = function () { content.previewController.abort(); };
  view.append(bar, content);
  return view;
}
