import { validateLink, attachPlot } from './academic-linked-plot.js';
import { node } from './answer-view.js';
import JXG from '../vendor/answer-geometry.js';

var types = new Set(['point', 'freePoint', 'line', 'segment', 'circle', 'intersection', 'perpendicular', 'measurement']);
export function validateConstruction(spec) {
  if (!spec || !Array.isArray(spec.objects) || !spec.objects.length || spec.objects.length > 80) throw Error('Invalid geometry');
  var ids = new Map();
  spec.objects.forEach(function (o) {
    if (!o || typeof o.id !== 'string' || !/^[A-Za-z][A-Za-z0-9]{0,29}$/.test(o.id) || ids.has(o.id) || !types.has(o.type)) throw Error('Invalid geometry object');
    if (o.label !== undefined && (typeof o.label !== 'string' || !/^[A-Za-z0-9]{1,20}$/.test(o.label))) throw Error('Invalid geometry label');
    var refs = o.type === 'segment' || o.type === 'line' ? o.points : o.type === 'circle' ? [o.center, o.through] : o.type === 'intersection' ? [o.first, o.second] : o.type === 'perpendicular' ? [o.point, o.line] : o.type === 'measurement' ? [o.first, o.second] : [];
    if (o.type === 'segment' || o.type === 'line') {
      if (!Array.isArray(refs) || refs.length !== 2 || refs.some(function (id) { return !ids.has(id) || !['point', 'freePoint', 'intersection'].includes(ids.get(id)); })) throw Error('Invalid line parents');
    } else if (o.type === 'circle') {
      if (![o.center, o.through].every(function (id) { return ids.has(id) && ['point', 'freePoint', 'intersection'].includes(ids.get(id)); })) throw Error('Invalid circle parents');
    } else if (o.type === 'intersection') {
      if (![o.first, o.second].every(function (id) { return ids.has(id) && ['line', 'segment', 'circle', 'perpendicular'].includes(ids.get(id)); })) throw Error('Invalid intersection parents');
      if (o.index !== undefined && o.index !== 0 && o.index !== 1) throw Error('Invalid intersection branch');
    } else if (o.type === 'perpendicular') {
      if (!ids.has(o.point) || !['point', 'freePoint', 'intersection'].includes(ids.get(o.point)) || !ids.has(o.line) || !['line', 'segment', 'perpendicular'].includes(ids.get(o.line))) throw Error('Invalid perpendicular parents');
    } else if (o.type === 'measurement') {
      var measure = o.measure || 'distance';
      var measurePoints = o.points || (measure === 'distance' ? [o.first, o.second] : null);
      var required = ['point', 'freePoint', 'intersection'];
      if (!['distance', 'angle', 'area'].includes(measure) || !Array.isArray(measurePoints) || (measure === 'distance' && measurePoints.length !== 2) || (measure === 'angle' && measurePoints.length !== 3) || (measure === 'area' && (measurePoints.length < 3 || measurePoints.length > 20)) || measurePoints.some(function (id) { return !ids.has(id) || !required.includes(ids.get(id)); })) throw Error('Invalid measurement parents');
    }
    if ((o.type === 'point' || o.type === 'freePoint') && (![o.x, o.y].every(function (n) { return Number.isFinite(n) && n >= -100 && n <= 100; }))) throw Error('Invalid point');
    ids.set(o.id, o.type);
  });
  if (spec.linkedPlot !== undefined) validateLink(spec.linkedPlot, ids);
  return true;
}

export function renderGeometry(root, spec) {
  validateConstruction(spec);
  if (!customElements.get('clay-geometry-board')) {
    customElements.define('clay-geometry-board', class extends HTMLElement {
      connectedCallback() { this.mountBoard(); }
      disconnectedCallback() { this.releaseBoard(); }
    });
  }
  var host = node('clay-geometry-board'); host.style.cssText = 'display:flex;flex-direction:column;gap:8px;width:min(100%,520px);margin:auto';
  host.mountBoard = function () {
    if (host._geometryBoard) return;
    var canvas = node('div');
    canvas.className = 'geometry-canvas';
    canvas.style.cssText = 'width:100%;height:360px;flex:none';
    var measurements = node('div');
    measurements.className = 'geometry-measurements';
    measurements.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:4px 12px';
    host.replaceChildren(canvas, measurements);
    var extent = 8;
    spec.objects.forEach(function (o) {
      if (o.type === 'point' || o.type === 'freePoint') extent = Math.max(extent, Math.abs(o.x), Math.abs(o.y));
    });
    extent = extent <= 8 ? 10 : extent + 4;
    var board = JXG.JSXGraph.initBoard(canvas, { boundingbox: [-extent, extent, extent, -extent], keepaspectratio: true, axis: true, showCopyright: false, showNavigation: true });
    host._geometryBoard = board;
    var elements = Object.create(null), readings = [];
    var pointSelect = null, pointX = null, pointY = null;
    function measurementValue(o) {
      var pts = (o.points || [o.first, o.second]).map(function (id) { return elements[id]; });
      var value;
      if ((o.measure || 'distance') === 'distance') value = pts[0].Dist(pts[1]);
      else if (o.measure === 'angle') {
        var a = pts[0], b = pts[1], c = pts[2];
        var ux = a.X() - b.X(), uy = a.Y() - b.Y(), vx = c.X() - b.X(), vy = c.Y() - b.Y();
        var denominator = Math.hypot(ux, uy) * Math.hypot(vx, vy);
        if (!denominator) return 'Undefined angle';
        value = Math.atan2(Math.abs(ux * vy - uy * vx), ux * vx + uy * vy) * 180 / Math.PI;
      } else {
        value = 0;
        for (var i = 0; i < pts.length; i++) { var j = (i + 1) % pts.length; value += pts[i].X() * pts[j].Y() - pts[j].X() * pts[i].Y(); }
        value = Math.abs(value) / 2;
      }
      if (!Number.isFinite(value)) return 'Undefined';
      return Number(value).toFixed(o.measure === 'angle' ? 2 : 3) + (o.measure === 'angle' ? '°' : '');
    }
    function updateMeasurements() {
      readings.forEach(function (reading) { reading.output.textContent = measurementValue(reading.object); });
      syncPointInputs();
    }
    function syncPointInputs() {
      if (!pointSelect) return;
      var point = elements[pointSelect.value];
      if (!point) return;
      if (document.activeElement !== pointX) pointX.value = String(point.X());
      if (document.activeElement !== pointY) pointY.value = String(point.Y());
    }
    spec.objects.forEach(function (o) {
      var p = o.points || [];
      if (o.type === 'point' || o.type === 'freePoint') elements[o.id] = board.create('point', [o.x, o.y], { name: o.label || o.id, fixed: o.type === 'point' });
      else if (o.type === 'segment') elements[o.id] = board.create('segment', p.map(function (id) { return elements[id]; }));
      else if (o.type === 'line') elements[o.id] = board.create('line', p.map(function (id) { return elements[id]; }));
      else if (o.type === 'circle') elements[o.id] = board.create('circle', [elements[o.center], elements[o.through]]);
      else if (o.type === 'intersection') elements[o.id] = board.create('intersection', [elements[o.first], elements[o.second], o.index || 0], { name: o.label || o.id });
      else if (o.type === 'perpendicular') elements[o.id] = board.create('perpendicular', [elements[o.line], elements[o.point]]);
      else if (o.type === 'measurement') {
        var row = node('div');
        row.style.cssText = 'overflow-wrap:anywhere;word-break:break-word';
        var label = node('strong', o.label || o.id);
        label.style.cssText = 'overflow-wrap:anywhere;word-break:break-word';
        var output = node('output');
        output.setAttribute('aria-label', (o.label || o.id) + ' measurement');
        row.append(label, node('span', ' '), output);
        measurements.appendChild(row);
        readings.push({ object: o, output: output });
      }
    });

    var freePoints = spec.objects.filter(function (o) { return o.type === 'freePoint'; });
    if (freePoints.length) {
      var controls = node('div');
      controls.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,110px),1fr));gap:6px;width:100%;min-width:0;box-sizing:border-box';
      function coordinateLabel(title, input) {
        var label = node('label', title);
        label.style.cssText = 'display:flex;flex-direction:column;min-width:0;overflow-wrap:anywhere';
        input.style.cssText = 'width:100%;min-width:0;max-width:100%;box-sizing:border-box';
        label.appendChild(input);
        controls.appendChild(label);
      }
      var selectLabel = node('label', 'Move point');
      selectLabel.style.cssText = 'display:flex;flex-direction:column;min-width:0;overflow-wrap:anywhere';
      pointSelect = node('select');
      pointSelect.setAttribute('aria-label', 'Move point');
      pointSelect.style.cssText = 'width:100%;min-width:0;max-width:100%;box-sizing:border-box';
      freePoints.forEach(function (o) { pointSelect.appendChild(node('option', o.id)).value = o.id; });
      selectLabel.appendChild(pointSelect);
      controls.appendChild(selectLabel);
      pointX = node('input');
      pointX.type = 'number';
      pointX.step = 'any';
      pointX.min = '-100';
      pointX.max = '100';
      pointX.setAttribute('aria-label', 'Point x');
      coordinateLabel('Point x', pointX);
      pointY = node('input');
      pointY.type = 'number';
      pointY.step = 'any';
      pointY.min = '-100';
      pointY.max = '100';
      pointY.setAttribute('aria-label', 'Point y');
      coordinateLabel('Point y', pointY);
      var status = node('output');
      status.setAttribute('aria-live', 'polite');
      status.style.cssText = 'grid-column:1/-1;overflow-wrap:anywhere';
      controls.appendChild(status);
      function commitPoint() {
        var point = elements[pointSelect.value];
        var xText = pointX.value.trim(), yText = pointY.value.trim();
        var x = Number(xText), y = Number(yText);
        if (!point || !xText || !yText || !Number.isFinite(x) || !Number.isFinite(y) || x < -100 || x > 100 || y < -100 || y > 100) {
          status.textContent = 'Enter coordinates from -100 to 100.';
          return false;
        }
        status.textContent = '';
        point.setPosition(JXG.COORDS_BY_USER, [x, y]);
        board.update();
        return true;
      }
      pointSelect.addEventListener('change', function () { status.textContent = ''; syncPointInputs(); });
      [pointX, pointY].forEach(function (input) {
        input.addEventListener('change', commitPoint);
        input.addEventListener('keydown', function (event) {
          if (event.key === 'Enter') {
            event.preventDefault();
            commitPoint();
          }
        });
      });
      syncPointInputs();
      host.appendChild(controls);
    }
    if (spec.linkedPlot) {
      var refresh = attachPlot(host, spec.linkedPlot, elements[spec.linkedPlot.point]);
      board.on('update', refresh);
      refresh();
    }
    board.on('update', updateMeasurements);
    updateMeasurements();
  };
  host.releaseBoard = function () {
    var board = host._geometryBoard;
    if (!board) return;
    Promise.resolve().then(function () {
      if (!host.isConnected && host._geometryBoard === board) {
        host.stopPlot?.();
        JXG.JSXGraph.freeBoard(board);
        host._geometryBoard = null;
      }
    });
  };
  root.appendChild(host);
  return 'Interactive geometry';
}
