import { store } from './store.js';
import { getWs } from './ws-ref.js';
import { showToast } from './utils.js';

var sequence = 0;
var requests = new Map();

export function handleChatPermissions(msg) {
  var request = requests.get(msg.requestId);
  if (!request || msg.slug !== request.slug) return;
  requests.delete(msg.requestId);
  clearTimeout(request.timer);
  if (msg.ok && request.ws === getWs()) request.resolve(Object.assign({}, msg.preference, { revision: msg.revision }));
  else request.reject(new Error(msg.error || "Chat permissions are unavailable."));
}

function requestPreference(slug, preference, revision) {
  return new Promise(function (resolve, reject) {
    var ws = getWs();
    if (!ws || ws.readyState !== 1) return reject(new Error("Reconnect to change chat permissions."));
    var id = "chat-permissions-" + (++sequence);
    var timer = setTimeout(function () {
      requests.delete(id);
      reject(new Error("Could not confirm chat permissions. Reopen settings to check."));
    }, 10000);
    requests.set(id, { slug: slug, ws: ws, resolve: resolve, reject: reject, timer: timer });
    try {
      if (ws.send(JSON.stringify({ type: preference ? "set_chat_permissions" : "get_chat_permissions",
        requestId: id, slug: slug, revision: revision, preference: preference })) === false) throw new Error("Could not send chat permissions.");
    } catch (error) {
      clearTimeout(timer);
      requests.delete(id);
      reject(error);
    }
  });
}

export function chooseYolo(slug, sessionId, send, current) {
  if (store.get('yoloChoice')) return false;
  var ws = getWs();
  var target = { slug: slug, sessionId: sessionId };
  store.set({ yoloChoice: target });
  function reset() {
    if (store.get('yoloChoice') === target) store.set({ yoloChoice: null });
  }
  function valid() {
    return store.get('yoloChoice') === target && ws === getWs() && slug === store.get('currentSlug') && current();
  }
  requestPreference(slug).then(function (pref) {
    if (!valid()) return reset();
    if (!pref.ask) { reset(); return send(); }
    var dialog = document.createElement('dialog');
    dialog.className = 'confirm-dialog yolo-choice';
    dialog.setAttribute('aria-labelledby', 'yolo-choice-title');
    dialog.setAttribute('aria-describedby', 'yolo-description');
    dialog.innerHTML = '<h2 id="yolo-choice-title">Use YOLO for this chat or future chats too?</h2>' +
      '<p id="yolo-description">YOLO lets the agent change files and run commands without asking. In shared chats, the mode applies to everyone in the chat. The default only affects new chats you create in this project.</p>' +
      '<label><input type="checkbox"> Don\'t ask me again</label>' +
      '<p class="settings-hint">Change this later in ' + (store.get('permissions') && store.get('permissions').projectSettings === false ?
        'the project menu → My chat permissions' : 'Project Settings → General') + '.</p>' +
      '<div class="confirm-actions"><button type="button" class="confirm-btn confirm-cancel" autofocus>Cancel</button>' +
      '<button type="button" class="confirm-btn confirm-cancel" data-choice="once">This chat only</button>' +
      '<button type="button" class="confirm-btn confirm-ok" data-choice="future">Use for new chats</button></div>';
    dialog.addEventListener('close', function () { dialog.remove(); reset(); }, { once: true });
    dialog.addEventListener('click', function (event) {
      var button = event.target.closest('button');
      if (!button || !dialog.open) return;
      var choice = button.dataset.choice;
      var remember = dialog.querySelector('input').checked;
      dialog.close();
      if (!choice) return;
      if (!valid()) return showToast("The chat changed. Select YOLO again.", "error");
      var future = choice === "future";
      var change = future ? { mode: "bypassPermissions" } : undefined;
      if (remember) change = Object.assign({}, change, { ask: false });
      send(change, pref.revision);
    });
    document.body.appendChild(dialog);
    dialog.showModal();
  }).catch(function (error) { reset(); showToast(error.message, "error"); });
  return true;
}

export function loadChatPermissions(slug, project) {
  var panel = document.getElementById('ps-chat-permissions');
  if (!panel) return;
  store.set({ chatPermissionSettings: null });
  panel.hidden = project.contentAccess === false || !!project.isMate || /^mate-/.test(slug);
  if (panel.hidden) return;
  bindPreferences(panel, slug, function () {
    return store.get('projectSettingsSlug') === slug;
  });
}

export function openMyChatPermissions(slug) {
  var source = document.getElementById('ps-chat-permissions');
  if (!source || !slug || /^mate-/.test(slug)) return;
  var dialog = document.createElement('dialog');
  dialog.className = 'confirm-dialog yolo-choice my-chat-permissions';
  dialog.setAttribute('aria-labelledby', 'my-chat-title');
  dialog.innerHTML = '<h2 id="my-chat-title">My chat permissions</h2>' +
    '<form method="dialog" class="confirm-actions"><button class="confirm-btn confirm-cancel">Close</button></form>';
  var panel = source.querySelector('.settings-field').cloneNode(true);
  var picker = panel.querySelector('.settings-picker');
  if (picker) picker.remove();
  var select = panel.querySelector('select');
  select.id = 'my-chat-mode';
  select.classList.remove('settings-native-select');
  select.removeAttribute('aria-hidden');
  select.removeAttribute('tabindex');
  panel.querySelector('label').htmlFor = select.id;
  dialog.insertBefore(panel, dialog.querySelector('form'));
  dialog.addEventListener('close', function () { dialog.remove(); }, { once: true });
  document.body.appendChild(dialog);
  dialog.showModal();
  bindPreferences(panel, slug, function () { return dialog.open; });
}

function bindPreferences(panel, slug, current) {
  var mode = panel.querySelector('select');
  var ask = panel.querySelector('input');
  var status = panel.querySelector('[role="status"]');
  var state = { slug: slug };
  store.set({ chatPermissionSettings: state });
  function update(value) {
    mode.disabled = ask.disabled = true;
    status.textContent = value ? "Saving…" : "Loading…";
    requestPreference(slug, value, state.revision).then(function (saved) {
      if (store.get('chatPermissionSettings') !== state || !current()) return;
      state.revision = saved.revision;
      mode.value = saved.mode;
      ask.checked = saved.ask;
      mode.disabled = ask.disabled = false;
      status.textContent = value ? "Saved" : "";
    }).catch(function (error) {
      if (store.get('chatPermissionSettings') === state) status.textContent = error.message;
    });
  }
  mode.value = "inherit";
  ask.checked = true;
  panel.onchange = function (event) {
    if (current() && !mode.disabled) update(event.target === mode ? { mode: mode.value } : { ask: ask.checked });
  };
  update();
}
