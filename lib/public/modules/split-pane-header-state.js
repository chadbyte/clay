import { store } from './store.js';
import { getCachedSessions } from './sidebar-sessions.js';
import { livePaneBinding, paneTarget, samePaneTarget } from './pane-binding.js';

function exactReadyPane(paneEl, frame) {
  if (!paneEl || !frame || !frame.clayPane || !store.get('connected') || frame.dataset.requestedSessionId) return false;
  var live = frame.clayPane.identity();
  var sessionId = Number(paneEl.dataset.sessionId);
  var target = live && paneTarget(store.snap(), getCachedSessions(), live.sessionId);
  return !!(live && live.ready && sessionId === live.sessionId && Number(frame.dataset.sessionId) === live.sessionId &&
    live.binding && live.binding.sessionOriginId === frame.dataset.sessionOriginId &&
    samePaneTarget(target, live.binding) && livePaneBinding(frame));
}

export function syncPaneHeaderState(paneEl) {
  var header = paneEl && paneEl.querySelector('.split-pane-header');
  var frame = paneEl && paneEl.querySelector('.split-pane-frame');
  if (!header || !frame) return false;
  var ready = exactReadyPane(paneEl, frame);
  header.setAttribute('aria-busy', ready ? 'false' : 'true');
  header.dataset.paneLoading = ready ? 'false' : 'true';
  header.inert = !ready;
  var actions = header.querySelectorAll('.split-pane-info, .split-pane-force-stop, .split-pane-search, .split-pane-context, .split-pane-sidebar, .split-view-arrange-trigger');
  for (var i = 0; i < actions.length; i++) {
    var action = actions[i];
    if (!ready) {
      if (action.dataset.panePriorDisabled == null) action.dataset.panePriorDisabled = action.disabled ? 'true' : 'false';
      action.disabled = true;
    } else if (action.dataset.panePriorDisabled != null) {
      action.disabled = action.dataset.panePriorDisabled === 'true';
      delete action.dataset.panePriorDisabled;
    }
  }
  var force = header.querySelector('.split-pane-force-stop');
  if (force) {
    var session = getCachedSessions().find(function (item) { return item.id === Number(paneEl.dataset.sessionId); });
    var support = session && session.forceTermination;
    var terminate = !!support && support.supported === true;
    var disconnect = terminate && support.scope === 'query-connection';
    force.dataset.stopRevision = support && support.revision || '';
    force.dataset.stopMode = disconnect ? 'disconnect' : terminate ? 'force' : 'interrupt';
    force.disabled = !ready;
    force.title = disconnect ? 'Disconnect session and Workers and pause their queues' : terminate ? 'Force stop session and all its Workers' : 'Stop session and pause its queue';
    force.setAttribute('aria-label', disconnect ? 'Disconnect session and Workers' : terminate ? 'Force stop session' : 'Stop session');
    force.setAttribute('aria-disabled', force.disabled ? 'true' : 'false');
  }
  var close = paneEl.querySelector('.split-pane-close');
  if (close) {
    close.hidden = false;
    close.disabled = !ready;
    close.title = 'Close pane';
    close.setAttribute('aria-label', 'Close pane');
  }
  var title = paneEl.querySelector('.split-pane-title');
  if (title) title.setAttribute('aria-disabled', ready ? 'false' : 'true');
  return ready;
}
