import { store } from './store.js';
import { getWs } from './ws-ref.js';
import { showToast } from './utils.js';

var requestSequence = 0;
var initialized = false;

function selectElement() {
  return document.getElementById("ps-session-visibility-default");
}

function pendingState() {
  return (store.get('projectSessionVisibilityState') || {}).pending || null;
}

function activeState() {
  return (store.get('projectSessionVisibilityState') || {}).active || null;
}

function setVisibilityState(active, pending) {
  store.set({ projectSessionVisibilityState: { active: active || null, pending: pending || null } });
}

function setSelectState(select, value, disabled) {
  if (!select) return;
  select.value = value;
  select.disabled = !!disabled;
}

// Editable for any authorised selected project: the server re-authorises the
// exact slug (owner, permission, access, worktree) and echoes it back.
function isReadOnly(active) {
  return !active || !active.authorized || active.isWorktree;
}

function renderActiveState() {
  var active = activeState();
  var pending = pendingState();
  var select = selectElement();
  var inheritedHint = document.getElementById("ps-session-visibility-default-inherited-hint");
  if (inheritedHint) inheritedHint.classList.toggle("hidden", !(active && active.isWorktree));
  if (!select || !active) return;
  // One request at a time: a pending change for any project holds the control.
  var disabled = isReadOnly(active) || !!pending;
  var saving = pending && pending.slug === active.slug ? pending : null;
  setSelectState(select, saving && !saving.imported ? saving.requested : active.effectiveValue, disabled);
  setSelectState(document.getElementById("ps-import-visibility"),
    saving && saving.imported ? saving.requested : active.importValue, disabled || !active.importAvailable);
}

// The server requires the project owner plus the projectSettings permission.
// An administrator who is not the owner may see the value but not change it.
function visibilityAccess(project) {
  var users = store.get('cachedAllUsers') || [];
  var userId = store.get('myUserId');
  var currentUser = null;
  for (var i = 0; i < users.length; i++) {
    if (users[i].id === userId) { currentUser = users[i]; break; }
  }
  var permitted = !store.get('permissions') || store.get('permissions').projectSettings !== false;
  var owner = !!(project && project.projectOwnerId && project.projectOwnerId === userId);
  var admin = !!(currentUser && currentUser.role === "admin");
  var multi = !!(store.get('isMultiUserMode') && project && project.contentAccess !== false && permitted);
  return { visible: multi && (owner || admin), editable: multi && owner };
}

export function initProjectSessionVisibilitySettings() {
  var select = selectElement();
  if (!select || initialized) return;
  initialized = true;
  function bind(control, imported) {
    if (!control) return;
    control.addEventListener("change", function () {
      var ws = getWs();
      var active = activeState();
      if (!active || !active.slug || !ws || ws.readyState !== 1 || pendingState() || isReadOnly(active) ||
          (imported && !active.importAvailable)) return renderActiveState();
      var requestId = "project-session-visibility-" + Date.now() + "-" + (++requestSequence);
      var value = control.value;
      setVisibilityState(active, { requestId: requestId, slug: active.slug, requested: value, imported: imported });
      renderActiveState();
      ws.send(JSON.stringify({ type: imported ? "set_imported_session_visibility" : "set_project_session_visibility_default",
        slug: active.slug, visibility: value, requestId: requestId }));
    });
  }
  bind(select, false);
  bind(document.getElementById("ps-import-visibility"), true);

  store.subscribe(function (state, previous) {
    if (state.connected || previous.connected !== true) return;
    var pending = pendingState();
    if (!pending) return;
    var active = activeState();
    setVisibilityState(active, null);
    renderActiveState();
  });
}

export function populateProjectSessionVisibilitySettings(slug, project) {
  var field = document.getElementById("ps-session-visibility-default-field");
  var select = selectElement();
  var access = visibilityAccess(project);
  if (field) field.style.display = access.visible ? "" : "none";
  var ownerHint = document.getElementById("ps-session-visibility-default-owner-hint");
  if (ownerHint) ownerHint.classList.toggle("hidden", !(access.visible && !access.editable));
  if (!select) return;
  var value = project && project.sessionVisibilityDefault === "shared" ? "shared" : "private";
  var importField = document.getElementById("ps-import-visibility-field");
  var importAvailable = access.visible && !store.get("isOsUsers") && !project.isMate;
  if (importField) importField.style.display = importAvailable ? "" : "none";
  var active = { slug: slug || "", effectiveValue: value, importAvailable: importAvailable,
    importValue: project && project.importedSessionVisibility === "inherit" ? "inherit" : "private",
    isWorktree: !!(project && project.isWorktree), authorized: access.editable };
  var pending = pendingState();
  setVisibilityState(active, pending);
  renderActiveState();
}

export function refreshProjectSessionVisibilitySettings(projects) {
  var select = selectElement();
  if (!select) return;
  var active = activeState();
  var slug = active && active.slug || "";
  var source = Array.isArray(projects) ? projects : [];
  for (var i = 0; i < source.length; i++) {
    if (source[i] && source[i].slug === slug) {
      populateProjectSessionVisibilitySettings(slug, source[i]);
      return;
    }
  }
}

export function handleProjectSessionVisibilityDefault(msg) {
  var pending = pendingState();
  if (!pending || msg.requestId !== pending.requestId || msg.slug !== pending.slug) return;
  var active = activeState();
  if (active && active.slug === msg.slug) {
    if (msg.ok) {
      var value = msg.visibility || pending.requested;
      active = Object.assign({}, active, pending.imported
        ? { importValue: value === "inherit" ? "inherit" : "private" }
        : { effectiveValue: value === "shared" ? "shared" : "private" });
    } else showToast(msg.error || "Could not save the visibility setting.", "error");
  }
  setVisibilityState(active, null);
  renderActiveState();
}
