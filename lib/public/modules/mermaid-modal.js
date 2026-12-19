import { refreshIcons } from './icons.js';
import { store } from './store.js';

export function showMermaidModal(svgHtml, opener) {
  var modal = document.getElementById('mermaid-modal');
  var body = document.getElementById('mermaid-modal-body');
  var download = document.getElementById('mermaid-download-btn');
  var close = modal?.querySelector('button[title="Close"]');
  if (!body || !download || !close) return;
  modal.dismissDiagram?.(false);
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', 'Diagram');
  body.innerHTML = svgHtml;
  modal.classList.remove('hidden');
  refreshIcons();
  download.onclick = function () { downloadMermaidPng(body.querySelector('svg')); };

  function handleKey(event) {
    if (event.key !== 'Escape' && event.key !== 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') return dismiss(true);
    // The two header actions are the only interactive controls in this preview.
    var active = document.activeElement;
    if (active === close || (active !== download && !event.shiftKey)) download.focus();
    else close.focus();
  }

  function dismiss(restoreFocus) {
    delete modal.dismissDiagram;
    document.removeEventListener('keydown', handleKey, true);
    observer.disconnect();
    unsubscribe();
    download.onclick = null;
    modal.classList.add('hidden');
    body.replaceChildren();
    if (restoreFocus && opener?.isConnected) opener.focus();
  }

  var keys = ['activeSessionId','sessionOriginId','myUserId','currentSlug','projectSplitViewSocketGeneration'];
  var unsubscribe = store.subscribe(function (next, prev) {
    if (keys.some(function (key) { return next[key] !== prev[key]; }) ||
        (next.panePendingBinding || next.paneCommittedBinding) !== (prev.panePendingBinding || prev.paneCommittedBinding) ||
        (next.replayingHistory && !prev.replayingHistory)) dismiss(false);
  });
  var observer = new MutationObserver(function () {
    if (!modal.isConnected || (opener && !opener.isConnected)) dismiss(false);
  });
  observer.observe(document.body, {childList:true, subtree:true});
  modal.dismissDiagram = dismiss;
  document.addEventListener('keydown', handleKey, true);
  close.focus();
}

export function closeMermaidModal() {
  document.getElementById('mermaid-modal')?.dismissDiagram?.(true);
}

export function downloadMermaidPng(svgEl) {
  if (!svgEl) return;
  var svgClone = svgEl.cloneNode(true);
  // Ensure dimensions
  var bbox = svgEl.getBoundingClientRect();
  var scale = 2; // 2x for retina quality
  var w = bbox.width * scale;
  var h = bbox.height * scale;
  svgClone.setAttribute("width", w);
  svgClone.setAttribute("height", h);

  var serializer = new XMLSerializer();
  var svgStr = serializer.serializeToString(svgClone);
  var svgBlob = new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" });
  var url = URL.createObjectURL(svgBlob);

  var img = new Image();
  img.onload = function () {
    var canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext("2d");
    // Dark background
    ctx.fillStyle = "#1E1D1A";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    URL.revokeObjectURL(url);

    canvas.toBlob(function (blob) {
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "diagram.png";
      a.click();
      URL.revokeObjectURL(a.href);
    }, "image/png");
  };
  img.src = url;
}
