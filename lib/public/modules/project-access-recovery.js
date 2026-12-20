import { store } from './store.js';

// Hard navigation destroys detached panels, cached transcripts and sockets.
// Clear the rendered document first so revoked content cannot linger while the
// replacement page is loading or when that request fails.
export function leaveRevokedProject(url) {
  store.set({ activeSessionId: null, activeProjectSlug: null, sessionActivatedProjectSlug: null, sessions: [], splitPanes: null });
  document.body.replaceChildren();
  window.location.replace(url || "/");
}

export function reconnectDestination(info, slug) {
  if (!slug || !info || !Array.isArray(info.projects)) return null;
  var project = info.projects.find(function (item) { return item.slug === slug; });
  if (!project) return "/";
  return project.contentAccess === false ? "/p/" + encodeURIComponent(slug) + "/" : null;
}

export function requiresSignIn(res) {
  if (res.type === "opaqueredirect" || res.status === 401 || res.status === 403) return true;
  if (res.status !== 200) return false;
  var mime = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  return mime !== "application/json" && !mime.endsWith("+json");
}

export function showReconnectSignIn() {
  var message = document.getElementById("connect-overlay-msg");
  var button = document.getElementById("connect-sign-in");
  if (message) message.textContent = "Sign in to reconnect.";
  if (button) {
    button.hidden = false;
    button.onclick = function () { window.top.location.reload(); };
    var frame = window.frameElement;
    var surface = frame && frame.closest("#contextual-clay");
    if (surface) {
      if (!frame.hidden) surface.dispatchEvent(new window.parent.CustomEvent("contextual-clay-availability"));
      return;
    }
    button.focus();
  }
}
