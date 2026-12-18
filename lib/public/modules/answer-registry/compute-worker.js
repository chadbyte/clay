import { hostLimits, audioCharacters } from './catalog.js';

// One calculation per worker. Only bundled functions run here.
self.onmessage = async function (event) {
  self.onmessage = null;
  try {
    var request = event.data;
    if (typeof request.source !== 'string' || request.source.length > (request.task === 'spectrum' ? audioCharacters : hostLimits.characters)) throw Error();
    var input = JSON.parse(request.source);
    var result;
    switch (request.task) {
      case 'math':
        result = await (await import('../academic-calculation.js')).compute(input);
        break;
      case 'citation':
        result = await (await import('../academic-citation-compute.js')).compute(input);
        break;
      case 'fits':
        result = await (await import('../engineering-fits-data.js')).decode(input.base64, input.hdu);
        if (result.pixels.buffer.byteLength > hostLimits.imageBytes) throw Error();
        self.postMessage(result, [result.pixels.buffer]);
        return;
      case 'diff':
        result = await (await import('../specialised-diff-data.js')).compute(input);
        break;
      case 'spectrum':
        result = await (await import('../specialised-spectrum-data.js')).compute(input);
        break;
      case 'chart':
        result = (await import('../answer-chart-data.js')).compute(input);
        break;
      case 'layout':
        result = (await import('../answer-layout-data.js')).position(input);
        break;
      default: throw Error();
    }
    var text = JSON.stringify(result);
    if (text.length * 2 > hostLimits.resultBytes) throw Error();
    self.postMessage(text);
  } catch (error) {
    self.postMessage(null);
  }
};
