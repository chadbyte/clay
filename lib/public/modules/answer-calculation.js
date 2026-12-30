import { reserve } from './answer-registry/resources.js';
import { hostLimits } from './answer-registry/catalog.js';

// Jobs have fixed application entry points. Do not fall back to executing
// expensive calculations on the UI thread when workers are unavailable.
var active = 0;
import { tasks } from './answer-registry/tasks.js';

export function runCalculation(task, input, signal) {
  return new Promise(function (resolve, reject) {
    var job = tasks.get(task);
    if (!job || signal?.aborted || active >= hostLimits.concurrency) {
      throw Error('Calculation unavailable');
    }
    var source = JSON.stringify(input);
    if (source.length > job.characters) throw Error('Calculation input too large');
    var peak = source.length * 2 + job.peak;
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
      if (job.measure) {
        try { return finish(null, data, job.measure(data)); } catch (error) { return cancel(); }
      }
      if (typeof data !== 'string' || data.length * 2 > hostLimits.resultBytes) return cancel();
      try { finish(null, JSON.parse(data), data.length * 2); } catch (error) { finish(error); }
    };
    signal?.addEventListener('abort', cancel, { once:true });
    try { worker.postMessage({ task:task, source:source }); } catch (error) { finish(error); }
  });
}
