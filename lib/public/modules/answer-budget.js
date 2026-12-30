import { reserve, trackPreview } from './answer-registry/resources.js';
import { hostLimits } from './answer-registry/catalog.js';
import { validateSource } from './answer-registry/validate.js';

var running = 0;
var waiting = [];

function schedule() {
  while (waiting.length && running < hostLimits.concurrency) {
    running++;
    waiting.shift()();
  }
}

function validate(entry, source, signal, selectable) {
  // Only the host can supply row selection. Linked charts number colliding labels.
  var schema = selectable && entry.id === 'vega-lite'
    ? { ...entry.schema, distinctCategorySpellings:false } : entry.schema;
  var limits = entry.constraints;
  var json = entry.schema.format === 'json';
  if (source.length < limits.workerThreshold || !json) {
    return validateSource(source, schema, limits, entry.version);
  }
  return new Promise(function (resolve, reject) {
    // Both pane-assets/ and modules/ are siblings of the public modules directory.
    var worker = new Worker(new URL('../modules/answer-registry/check-worker.js', import.meta.url), { type: 'module' });
    function stop() {
      worker.terminate();
      signal.removeEventListener('abort', cancel);
    }
    function cancel() {
      stop();
      reject(Error('Response validation failed'));
    }
    worker.onerror = cancel;
    worker.onmessageerror = cancel;
    worker.onmessage = function (event) {
      stop();
      if (typeof event.data === 'string') resolve(event.data);
      else reject(Error('Response validation failed'));
    };
    signal.addEventListener('abort', cancel, { once: true });
    try { worker.postMessage({ source: source, schema: schema, limits: limits, version: entry.version }); }
    catch (error) { cancel(); }
  });
}

export function renderWithinBudget(entry, content, source, current, onOverflow) {
  if (typeof source !== 'string' || source.length > (entry.constraints.audioCharacters || hostLimits.characters) ||
      waiting.length >= hostLimits.queued) return Promise.reject(Error('Preview limit reached'));
  var input = entry.schema.trim ? source.trim() : source;
  if (input.length > (entry.constraints.audioCharacters || entry.constraints.characters)) return Promise.reject(Error('Preview limit reached'));
  return new Promise(function (resolve, reject) {
    waiting.push(async function () {
      var controller = content.previewController;
      var limit = entry.constraints.milliseconds;
      var deadline = performance.now() + limit;
      var timer;
      var monitor;
      function checkTime() {
        if ((current && !current()) || controller.signal.aborted || performance.now() > deadline) throw Error('Preview timed out');
      }
      async function run() {
        checkTime();
        reserve(controller.signal, source.length * 2, 0);
        var checked = await validate(entry, input, controller.signal, typeof content.selectItem === 'function');
        checkTime();
        var renderer = await entry.load();
        checkTime();
        var label = await renderer.render(content, checked, controller.signal, entry.id);
        checkTime();
        trackPreview(content, entry.constraints.elements, onOverflow);
        return label;
      }
      try {
        var timeout = new Promise(function (_, fail) {
          function stop() {
            controller.abort();
            fail(Error('Preview timed out'));
          }
          timer = setTimeout(stop, limit);
          // Content is still detached while the renderer is loading.
          if (current) monitor = setInterval(function () {
            if (!current()) stop();
          }, 100);
        });
        resolve(await Promise.race([run(), timeout]));
      } catch (error) {
        controller.abort();
        reject(error);
      } finally {
        clearTimeout(timer);
        clearInterval(monitor);
        running--;
        schedule();
      }
    });
    schedule();
  });
}
