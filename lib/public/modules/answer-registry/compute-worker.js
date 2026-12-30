import { tasks } from './tasks.js';
import { hostLimits } from './catalog.js';

// One calculation per worker. Only bundled functions run here.
self.onmessage = async function (event) {
  self.onmessage = null;
  try {
    var request = event.data;
    var job = tasks.get(request.task);
    if (!job || typeof request.source !== 'string' || request.source.length > job.characters) throw Error();
    var result = await job.run(JSON.parse(request.source));
    if (job.transfer) {
      job.measure(result);
      self.postMessage(result, job.transfer(result));
      return;
    }
    var text = JSON.stringify(result);
    if (text.length * 2 > hostLimits.resultBytes) throw Error();
    self.postMessage(text);
  } catch (error) {
    self.postMessage(null);
  }
};
