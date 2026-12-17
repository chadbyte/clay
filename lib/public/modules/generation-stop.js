import { store } from './store.js';
import { getWs } from './ws-ref.js';
import { isDriverOperatedView } from './worker-pane-lock.js';

function needsStop() {
  if (store.get('processing') || isDriverOperatedView()) return true;
  if (store.get('dmMode') || store.get('replayingHistory') || !store.get('activeSessionId')) return false;
  if (store.get('sessionIsProcessing') || store.get('hasInlineActivity')) return true;
  var queue = store.get('pendingMessageQueue');
  return !!queue && !queue.paused && queue.projectSlug === store.get('currentSlug') &&
    String(queue.sessionId) === String(store.get('activeSessionId')) && (queue.items || []).some(function (item) {
      return item.state === 'claimed' || item.state === 'pending' && (!item.schedule || item.schedule.ready === true);
    });
}

export function stopGeneration(force, revision) {
  var ws = getWs();
  if ((!needsStop() && force !== true && force !== 'header') || !store.get('connected') || !ws || ws.readyState !== 1) return false;
  var message = { type: force === true ? 'force_stop' : 'stop' };
  if (revision != null) message.stopRevision = revision;
  if (store.get('paneMode')) {
    var binding = store.get('paneCommittedBinding');
    if (!store.get('paneReady') || !binding || binding.sessionId !== store.get('activeSessionId') || binding.sessionOriginId !== store.get('sessionOriginId')) return false;
    message.paneBinding = binding;
  }
  ws.send(JSON.stringify(message));
  return true;
}

// Fallback Stop control for when Send cannot double as Stop: a draft sitting
// in the composer (Send stays Send so the draft can still go out), or a
// locked configured Worker pane (Send and the rest of the composer are
// hidden entirely). One button, two homes, moved rather than duplicated:
// beside Send in the ordinary composer action row, or a direct child of
// #input-area -- outside the composer that worker-pane-lock.js hides with
// #input-wrapper { display: none } -- when the pane is locked. Either way
// there is never more than one visible Stop, and a locked pane's hidden
// composer never takes the human's cancellation away with it.
export function initGenerationStop() {
  var button = document.getElementById('generation-stop');
  if (!button) return;
  var inputArea = document.getElementById('input-area');
  var actionRow = document.getElementById('input-bottom-right');
  var sendBtn = document.getElementById('send-btn');

  function place() {
    if (isDriverOperatedView()) {
      if (inputArea && button.parentNode !== inputArea) inputArea.appendChild(button);
    } else if (actionRow && button.parentNode !== actionRow) {
      actionRow.insertBefore(button, sendBtn || null);
    }
  }
  function sync() {
    button.classList.toggle('hidden', !needsStop());
    button.disabled = !store.get('connected');
    button.title = store.get('connected') ? 'Stop generating' : 'Reconnect to stop generating';
    place();
  }
  button.addEventListener('click', stopGeneration);
  store.subscribe(function (state, previous) {
    if (state.processing !== previous.processing || state.connected !== previous.connected
      || state.hasInlineActivity !== previous.hasInlineActivity
      || state.sessionIsProcessing !== previous.sessionIsProcessing || state.pendingMessageQueue !== previous.pendingMessageQueue
      || state.replayingHistory !== previous.replayingHistory || state.dmMode !== previous.dmMode || state.currentSlug !== previous.currentSlug
      || state.splitGroups !== previous.splitGroups || state.activeSessionId !== previous.activeSessionId
      || state.paneSessionId !== previous.paneSessionId) sync();
  });
  sync();
}
