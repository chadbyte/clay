import { downloadProjectFile } from './filebrowser-context-menu.js';

var assetRoot = '/pdf-preview-assets/';
var runtimeUrl = assetRoot + 'legacy/build/pdf.min.mjs';
var previews = new WeakMap();
var maxPixels = 4 * 1024 * 1024;

export function isPdfFile(path) {
  return /\.pdf$/i.test(path || '');
}

export function disposePdfPreview(body) {
  var preview = body && previews.get(body);
  if (!preview) return;
  previews.delete(body);
  preview.dispose();
}

function control(label, action) {
  var button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', action);
  return button;
}

export function showPdfUnavailable(body, path, message) {
  var status = document.createElement('div');
  status.className = 'file-pdf-status file-pdf-unavailable';
  var text = document.createElement('p');
  text.textContent = message || 'This PDF could not be previewed.';
  status.append(text, control('Download PDF', function () { downloadProjectFile(path); }));
  body.replaceChildren(status);
}

export function renderPdfPreview(body, path, revision) {
  var current = previews.get(body);
  if (current && current.path === path && current.revision === revision && body.contains(current.element)) return;
  disposePdfPreview(body);
  var preview = document.createElement('section');
  preview.className = 'file-pdf-preview';
  preview.setAttribute('aria-label', 'PDF preview');
  var toolbar = document.createElement('div');
  toolbar.className = 'file-pdf-toolbar';
  toolbar.hidden = true;
  var counter = document.createElement('span');
  counter.setAttribute('aria-live', 'polite');
  var previous = control('Previous page', function () { showPage(pageNumber - 1); });
  var next = control('Next page', function () { showPage(pageNumber + 1); });
  toolbar.append(previous, counter, next);
  var surface = document.createElement('div');
  surface.className = 'file-pdf-page';
  var status = document.createElement('p');
  status.className = 'file-pdf-status';
  status.setAttribute('role', 'status');
  status.textContent = 'Loading PDF…';
  surface.appendChild(status);
  preview.append(toolbar, surface);
  body.replaceChildren(preview);

  var abort = new AbortController(), loading, documentData, renderTask, library;
  var pageNumber = 1, renderedPage = 0, renderGeneration = 0, lastWidth = 0;
  var observer = new ResizeObserver(function () {
    if (documentData && availableWidth() !== lastWidth) showPage(pageNumber);
  });
  var lifetime = new MutationObserver(function () {
    if (!body.contains(preview)) disposePdfPreview(body);
  });
  previews.set(body, { path: path, revision: revision, element: preview, dispose: function () {
    abort.abort();
    observer.disconnect();
    lifetime.disconnect();
    if (renderTask) renderTask.cancel();
    if (loading) loading.destroy().catch(function () {});
    preview.remove();
  } });
  observer.observe(surface);
  lifetime.observe(body, { childList: true });

  function active() { return !abort.signal.aborted && preview.isConnected; }
  function unavailable(message) {
    if (!active()) return;
    disposePdfPreview(body);
    showPdfUnavailable(body, path, message);
  }
  function availableWidth() { return Math.max(1, Math.floor(surface.clientWidth - 16)); }

  async function showPage(number) {
    if (!active() || number < 1 || number > documentData.numPages) return;
    if (renderTask) renderTask.cancel();
    var generation = ++renderGeneration;
    pageNumber = number;
    lastWidth = availableWidth();
    var label = 'Page ' + number + ' of ' + documentData.numPages;
    previous.disabled = number === 1;
    next.disabled = number === documentData.numPages;
    var page;
    try {
      page = await documentData.getPage(number);
      if (!active() || generation !== renderGeneration) return;
      var size = page.getViewport({ scale: 1 });
      if (!(size.width > 0 && size.height > 0) || !Number.isFinite(size.width * size.height)) throw new Error('Invalid page size');
      var fit = Math.min(lastWidth / size.width, 2);
      var scale = Math.min(fit * (window.devicePixelRatio || 1), Math.sqrt(maxPixels / (size.width * size.height)),
        4096 / size.width, 4096 / size.height);
      var viewport = page.getViewport({ scale: scale });
      var canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      canvas.style.width = Math.max(1, Math.floor(size.width * fit)) + 'px';
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', label);
      renderTask = page.render({ canvas: canvas, viewport: viewport, annotationMode: library.AnnotationMode.DISABLE });
      await renderTask.promise;
      if (!active() || generation !== renderGeneration) return;
      var changedPage = renderedPage !== 0 && renderedPage !== number;
      surface.replaceChildren(canvas);
      counter.textContent = label;
      renderedPage = number;
      toolbar.hidden = false;
      if (changedPage) body.scrollTop = 0;
    } catch (error) {
      if (generation === renderGeneration) unavailable();
    } finally {
      if (generation === renderGeneration) renderTask = null;
      if (page) page.cleanup();
    }
  }

  async function load() {
    try {
      var response = await fetch('api/file/pdf-preview?path=' + encodeURIComponent(path), {
        credentials: 'same-origin', cache: 'no-store', signal: abort.signal,
      });
      if (!active()) return;
      if (!response.ok || response.headers.get('content-type') !== 'application/octet-stream') {
        unavailable(response.status === 413 ? 'PDF previews are limited to 5 MB.' : undefined);
        return;
      }
      library = await import(runtimeUrl);
      var bytes = await response.arrayBuffer();
      if (!active()) return;
      library.GlobalWorkerOptions.workerSrc = assetRoot + 'legacy/build/pdf.worker.min.mjs';
      loading = library.getDocument({
        data: new Uint8Array(bytes),
        cMapUrl: assetRoot + 'cmaps/', standardFontDataUrl: assetRoot + 'standard_fonts/', wasmUrl: assetRoot + 'wasm/',
        isEvalSupported: false, enableXfa: false, useWasm: false, stopAtErrors: true,
        maxImageSize: 16 * 1024 * 1024, canvasMaxAreaInBytes: 16 * 1024 * 1024,
      });
      documentData = await loading.promise;
      await showPage(1);
    } catch (error) { unavailable(); }
  }
  load();
}
