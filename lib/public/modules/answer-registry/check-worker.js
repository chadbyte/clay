import { validateSource } from './validate.js';

self.onmessage = function (event) {
  var request = event.data;
  try {
    self.postMessage(validateSource(request.source, request.schema, request.limits, request.version));
  } catch (error) {
    self.postMessage(null);
  }
};
