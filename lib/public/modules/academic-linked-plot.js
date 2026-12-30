import { renderWithinBudget } from './answer-budget.js';
import { languages } from './answer-registry/catalog.js';
import { parameterItems } from './answer-bindings.js';

function resolve(link, value) {
  return parameterItems({ language:'clay-plot', parameter:link.parameter, spec:link.plot }, value)[0].spec;
}

export function validateLink(link, ids) {
  if (!link || ids.get(link.point) !== 'freePoint' || !['x','y'].includes(link.axis) ||
      link.plot?.kind !== 'function') throw Error('Invalid construction link');
  resolve(link, 0);
}

// A construction supplies one number. The answer owns the immutable plot.
export function attachPlot(host, link, point) {
  var target = document.createElement('div');
  var label = document.createElement('output');
  host.append(label, target);
  var last, frame, controller;
  var readingsOpen = false;
  function stop() {
    cancelAnimationFrame(frame);
    controller?.abort();
  }
  host.stopPlot = stop;
  return function () {
    var value = link.axis === 'x' ? point.X() : point.Y();
    if (Object.is(value, last)) return;
    last = value;
    // A superseded render can leave the target empty between point moves.
    var readings = target.querySelector('details');
    if (readings) readingsOpen = readings.open;
    stop();
    target.replaceChildren();
    label.textContent = 'Plot unavailable';
    if (!Number.isFinite(value) || Math.abs(value) > 100) return;
    frame = requestAnimationFrame(async function () {
      var next = document.createElement('div');
      var active = new AbortController();
      controller = next.previewController = active;
      function current() { return !active.signal.aborted && host.isConnected; }
      try {
        var data = JSON.stringify(resolve(link, value));
        await renderWithinBudget(languages.get('clay-plot'), next, data, current, function () {
          active.abort();
          next.remove();
          label.textContent = 'Plot unavailable';
        });
        if (current()) {
          var disclosure = next.querySelector('details');
          if (disclosure) disclosure.open = readingsOpen;
          label.textContent = link.parameter + ' = ' + value;
          target.replaceChildren(next);
        } else active.abort();
      } catch (error) {
        active.abort();
      }
    });
  };
}
