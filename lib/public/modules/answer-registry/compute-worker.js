import { tasks } from './tasks.js';
import { hostLimits, audioCharacters } from './catalog.js';

// One calculation per worker. Only bundled functions run here.
self.onmessage = async function (event) {
  self.onmessage = null;
  try {
    var request = event.data;
    if (typeof request.source !== 'string' || request.source.length > (request.task === 'spectrum' ? audioCharacters : hostLimits.characters)) throw Error();
    var input = JSON.parse(request.source);
    var run = tasks.get(request.task);
    if (!run) throw Error('Unknown calculation');
    var result = await run(input);
    if (request.task === 'fits') {
      if (result.pixels.buffer.byteLength > hostLimits.imageBytes) throw Error();
      self.postMessage(result, [result.pixels.buffer]);
      return;
    }
    var text = JSON.stringify(result);
    if (text.length * 2 > hostLimits.resultBytes) throw Error();
    self.postMessage(text);
  } catch (error) {
    self.postMessage(null);
  }
};
