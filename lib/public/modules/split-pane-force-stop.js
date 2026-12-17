import { showToast } from './utils.js';
import { iconHtml } from './icons.js';
import { livePaneBinding, samePaneBinding } from './pane-binding.js';
import { syncPaneHeaderState } from './split-pane-header-state.js';
import { showConfirm, hideConfirm } from './app-misc.js';

export function createPaneForceStop(paneEl, frame) {
  var button = document.createElement('button');
  button.type = 'button'; button.className = 'split-pane-force-stop';
  button.setAttribute('aria-label', 'Force stop session'); button.title = 'Force stop session and all its Workers';
  button.innerHTML = iconHtml('power');
  button.addEventListener('click', function (event) {
    event.stopPropagation();
    if (!syncPaneHeaderState(paneEl) || button.disabled || !frame.contentWindow || !frame.clayPane || !livePaneBinding(frame)) return;
    var binding = frame.clayPane.identity().binding, sourceDocument = frame.contentDocument, settled = false;
    var title = paneEl.querySelector('.split-pane-title');
    var mode = button.dataset.stopMode, revision = button.dataset.stopRevision;
    var interrupt = mode === 'interrupt';
    var text = interrupt
      ? 'Interrupt ' + (title && title.textContent || 'this session') + ' and pause its queue? This also requests interruption of linked Workers. Commands or external requests already sent may still be running.'
      : mode === 'disconnect'
      ? 'Disconnect ' + (title && title.textContent || 'this session') + ' and all its Workers? Clay will pause their queues, request cancellation and terminate dedicated runtimes where supported. Shared providers and external commands may keep running. History stays open.'
      : 'Force stop all work in ' + (title && title.textContent || 'this session') + ' and all of its Workers? Queued messages will be paused. The pane and conversation history will stay open. Commands or external requests already sent may still be running.';
    function current() {
      return paneEl.isConnected && !paneEl.hidden && !paneEl.inert && frame.contentDocument === sourceDocument &&
        syncPaneHeaderState(paneEl) && !button.disabled && button.dataset.stopMode === mode && button.dataset.stopRevision === revision && livePaneBinding(frame, { paneBinding: binding }) && samePaneBinding(binding, frame.clayPane.identity().binding);
    }
    var modal = document.getElementById('confirm-modal'), panel = modal && modal.querySelector('.confirm-dialog');
    var cancel = document.getElementById('confirm-cancel'), ok = document.getElementById('confirm-ok');
    function cleanup() {
      settled = true;
      window.removeEventListener('keydown', onKey, true);
      if (panel) { panel.removeAttribute('role'); panel.removeAttribute('aria-modal'); panel.removeAttribute('aria-labelledby'); }
      if (current()) button.focus();
    }
    function onKey(event) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); hideConfirm(); return; }
      if (event.key !== 'Tab') return;
      event.preventDefault(); event.stopImmediatePropagation();
      var controls = [cancel, ok].filter(Boolean), index = controls.indexOf(document.activeElement);
      controls[(index + (event.shiftKey ? controls.length - 1 : 1)) % controls.length].focus();
    }
    showConfirm(text, function () {
      if (settled) return;
      var valid = current(); cleanup();
      if (!valid) {
        showToast('The session or its Workers changed. Review the current work and try Stop again.');
        return;
      }
      frame.contentWindow.postMessage({ type: interrupt ? 'clay-pane-stop' : 'clay-pane-force-stop', stopRevision: revision, paneBinding: binding }, window.location.origin);
    }, interrupt ? 'Stop session' : mode === 'disconnect' ? 'Disconnect and stop' : 'Force stop all work', true, cleanup);
    if (panel) { panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-labelledby', 'confirm-text'); }
    window.addEventListener('keydown', onKey, true);
    if (cancel) cancel.focus();
  });
  return button;
}
