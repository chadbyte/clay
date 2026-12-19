import { hostLimits } from './catalog.js';

// Reservations are owned by the preview signal, including while detached
// during construction. Charge data buffers separately from DOM admissions.
var bytes = 0;
var elements = 0;

export function reserve(signal, size, count) {
  if (signal?.aborted || !Number.isSafeInteger(size) || size < 0 ||
      !Number.isSafeInteger(count) || count < 0 ||
      size > hostLimits.liveBytes - bytes || count > hostLimits.liveElements - elements) {
    throw Error('Preview resource budget exceeded');
  }
  bytes += size;
  elements += count;
  var open = true;
  function release() {
    if (!open) return;
    open = false;
    bytes -= size;
    elements -= count;
    signal?.removeEventListener('abort', release);
  }
  signal?.addEventListener('abort', release, { once:true });
  return release;
}

// Keep one reservation per live bitmap, including those reserved before
// allocation by the graph adapter.
var bitmaps = new WeakMap();

function canvasMap(signal) {
  if (!bitmaps.has(signal)) {
    var map = new Map();
    bitmaps.set(signal, map);
    signal.addEventListener('abort', function () {
      map.clear();
      bitmaps.delete(signal);
    }, { once:true });
  }
  return bitmaps.get(signal);
}

export function reserveCanvas(signal, canvas, width, height) {
  if (!signal) return;
  if (signal.aborted) throw Error('Preview disposed');
  var map = canvasMap(signal);
  var size = width * height * 4;
  var previous = map.get(canvas);
  if (previous && previous.size === size) return;
  if (previous) previous.release();
  map.set(canvas, { size:size, release:reserve(signal, size, 0) });
}

// Reconcile the final state of each mutation batch. Reordering children
// must not charge twice, and shrinking a preview returns capacity.
export function trackPreview(content, limit, onOverflow) {
  var signal = content.previewController.signal;
  var map = canvasMap(signal);
  var count = 0;
  var release;
  var frames = new Set();
  var options = { subtree:true, childList:true, attributeFilter:['width','height'] };
  var observer = new MutationObserver(function (records) {
    if (records.some(function (record) {
      return record.type === 'childList' || record.target.localName === 'canvas';
    })) refresh();
  });
  function refresh() {
    if (signal.aborted) return;
    try { reconcile(); }
    catch (error) {
      content.previewController.abort();
      onOverflow(content);
    }
  }
  function disconnect() {
    observer.disconnect();
    frames.forEach(function (frame) { frame.removeEventListener('load', refresh); });
    frames.clear();
  }
  function reconcile() {
    // Rebind to the current roots so removed drawings and replaced WebGL
    // documents are not kept alive by the observer.
    disconnect();
    var roots = [content];
    var next = 0;
    var canvases = new Set();
    for (var root of roots) {
      var children = root.getElementsByTagName ? root.getElementsByTagName('*') : root.querySelectorAll('*');
      next += children.length;
      if (next > limit) throw Error('Preview too large');
      root.querySelectorAll('canvas').forEach(function (canvas) { canvases.add(canvas); });
      root.querySelectorAll('[data-preview-shadow]').forEach(function (host) {
        if (host.shadowRoot) roots.push(host.shadowRoot);
      });
      root.querySelectorAll('iframe').forEach(function (frame) {
        if (!frame.clayModel) return;
        frames.add(frame);
        frame.addEventListener('load', refresh);
        if (frame.contentDocument) roots.push(frame.contentDocument);
      });
    }
    if (next !== count) {
      if (release) release();
      release = reserve(signal, 0, next);
      count = next;
    }
    map.forEach(function (item, canvas) {
      if (!canvases.has(canvas)) {
        item.release();
        map.delete(canvas);
      }
    });
    for (var canvas of canvases) reserveCanvas(signal, canvas, canvas.width, canvas.height);
    roots.forEach(function (root) { observer.observe(root, options); });
  }
  signal.addEventListener('abort', disconnect, { once:true });
  reconcile();
}
