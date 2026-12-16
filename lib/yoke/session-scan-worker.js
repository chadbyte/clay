// Keep synchronous vendor database and transcript reads off the HTTP event
// loop. A short-lived worker has no adapter, user registry or project state.
var threads = require('node:worker_threads');
var data = threads.workerData;
var provider = require('./discover-local')[data.vendor];
Promise.resolve().then(function () { return provider.listSessions(data.options); }).then(function (rows) {
  threads.parentPort.postMessage(rows);
}).catch(function () { threads.parentPort.postMessage([]); });
