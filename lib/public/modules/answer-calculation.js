import { reserve } from './answer-registry/resources.js';
import { hostLimits, audioCharacters } from './answer-registry/catalog.js';

// Jobs have fixed application entry points. Do not fall back to executing
// expensive calculations on the UI thread when workers are unavailable.
var active = 0;
var tasks = new Set(['layout', 'chart', 'math', 'citation', 'fits', 'diff', 'spectrum']);

export function runCalculation(task, input, signal) {
  return new Promise(function (resolve, reject) {
    if (!tasks.has(task) || signal?.aborted || active >= hostLimits.concurrency) {
      throw Error('Calculation unavailable');
    }
    var source = JSON.stringify(input);
    if (source.length > (task === 'spectrum' ? audioCharacters : hostLimits.characters)) throw Error('Calculation input too large');
    // Reserve peak transport space before starting the job. FITS keeps
    // Float64 samples, RGBA image data and a canvas backing bitmap.
    var peak = source.length * 2 + (task === 'fits' ? hostLimits.imageBytes * 2 : hostLimits.resultBytes);
    var release = reserve(signal, peak, 0);
    var worker;
    try {
      worker = new Worker(new URL('../modules/answer-registry/compute-worker.js', import.meta.url), { type:'module' });
    } catch (error) {
      release();
      throw error;
    }
    active++;
    var deadline = performance.now() + hostLimits.calculationMs;
    var timer = setTimeout(cancel, hostLimits.calculationMs);
    function finish(error, value, size) {
      if (!worker) return;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      worker.terminate();
      worker = null;
      active--;
      release();
      if (error) return reject(error);
      try {
        if (signal) reserve(signal, size, 0);
        resolve(value);
      } catch (err) { reject(err); }
    }
    function cancel() { finish(Error('Calculation cancelled or unavailable')); }
    worker.onerror = cancel;
    worker.onmessageerror = cancel;
    worker.onmessage = function (event) {
      if (signal?.aborted || performance.now() > deadline) return cancel();
      var data = event.data;
      if (task === 'fits') {
        if (!(data?.pixels instanceof Float64Array) || data.pixels.buffer.byteLength > hostLimits.imageBytes ||
            !Number.isInteger(data.width) || !Number.isInteger(data.height) ||
            data.width < 1 || data.height < 1 || data.width > 1024 || data.height > 1024 ||
            data.width * data.height !== data.pixels.length) return cancel();
        return finish(null, data, data.pixels.buffer.byteLength * 1.5);
      }
      if (typeof data !== 'string' || data.length * 2 > hostLimits.resultBytes) return cancel();
      try { finish(null, JSON.parse(data), data.length * 2); } catch (error) { finish(error); }
    };
    signal?.addEventListener('abort', cancel, { once:true });
    try { worker.postMessage({ task:task, source:source }); } catch (error) { finish(error); }
  });
}
