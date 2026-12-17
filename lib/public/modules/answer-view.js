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
  el.addEventListener('click', function (event) { event.stopPropagation(); action(); });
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

function expand(content, label, opener) {
  var dialog = node('dialog');
  dialog.className = 'answer-expanded';
  dialog.setAttribute('aria-label', label);
  var home = content.parentNode;
  dialog.append(button('Close', function () { dialog.close(); }), content);
  home.appendChild(dialog);
  dialog.addEventListener('close', function () {
    dialog.before(content);
    dialog.remove();
    opener.focus({ preventScroll: true });
  }, { once: true });
  dialog.showModal();
}

export async function buildAnswerView(entry, source, inline) {
  if (!source.trim() || source.length > 100000) throw new Error('Invalid response size');
  var renderer = await entry.load();
  var content = node('div');
  content.className = 'answer-content';
  var label = await renderer.render(content, source);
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
      buildAnswerView(entry, source, false).then(function (copy) {
        if (panel.isConnected) panel.appendChild(copy);
      }).catch(function () { panel.appendChild(node('p', 'Preview unavailable.')); });
    }));
  }
  bar.append(button('Download source', function () { download(source, entry.filename); }));
  view.append(bar, content);
  return view;
}
