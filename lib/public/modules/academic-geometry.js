import { parallelSupports, secantRoot, lineIntersection, circleRoot, lineRoot, coordinate, rootPair } from './academic-geometry-radicals.js';
import { cross, dot, fraction, exactCoordinates, rebuildSupports, supportDirection } from './academic-geometry-support.js';
import { rationalNumber } from './answer-trig.js';
import { measureConstruction } from './academic-geometry-measure.js';
import { coordinateNumber } from './academic-linear.js';
import { validateLink, attachPlot } from './academic-linked-plot.js';
import { node } from './answer-view.js';
import JXG from '../vendor/answer-geometry.js';
import { parents, constructionIds } from './answer-registry/construction.js';

export function validateConstruction(spec) {
  var ids = constructionIds(spec);
  if (spec.linkedPlot !== undefined) validateLink(spec.linkedPlot, ids);
  return true;
}

function displayCoordinate(value) {
  if (!Array.isArray(value)) return NaN;
  var [base,denominator] = value;
  var result = rationalNumber(base,denominator);
  return Number.isFinite(result) && (result !== 0 || base === 0n) ? result : NaN;
}

// Compare offset + sign * sqrt(discriminant) with zero without a tolerance.
function nonnegative(offset, sign, discriminant) {
  if (sign > 0n) return offset >= 0n || offset * offset <= discriminant;
  return offset >= 0n && offset * offset >= discriminant;
}

// JSXGraph may leave a nearly parallel intersection in homogeneous form,
// or round a shared endpoint just outside a segment. Solve intersections
// from their live points on one decimal scale, before rounding either axis.
function crossing(first, second, index, derived, evidence) {
  var {contact, radial, shared} = evidence;
  if (first.circle) first = first.support;
  if (second.circle) second = second.support;
  var exact = exactCoordinates([first, second].flatMap(function (line) {
    return [line.origin, line.a, line.b, line.anchor || line.origin, contact || line.origin];
  }).concat(shared,evidence.parallel || []),derived,[first.squared,second.squared,evidence.centresSquared]);
  if (!exact) return [NaN, NaN];
  var { coordinates, difference, unit } = exact;
  function existing(point) {
    evidence.existing = point;
    return coordinates.get(point).map(function (value) { return fraction(value,unit); });
  }
  function outside(line, point) {
    return line.segment && dot(difference(point,line.a),difference(point,line.b)) > 0n;
  }
  function direction(line) {
    var d = difference(line.b, line.a);
    for (var i = 0; i < line.turns; i++) d = [d[1], -d[0]];
    // A perpendicular can inherit its axis from a reconstructed line.
    // Keep its exact direction but respect the chosen branch orientation.
    if ((line.base || line.anchor) && line.axis.vector && (d[0] || d[1])) {
      var v = supportDirection(line);
      return dot(d,v) < 0n ? [-v[0],-v[1]] : v;
    }
    return d;
  }
  function radiusSquared(circle) {
    if (circle.squared) return circle.squared[0] * (unit / circle.squared[1]) * unit;
    var radial = difference(circle.b, circle.origin);
    return dot(radial, radial);
  }

  function intersectCircle(circle, other) {
    var sign = index ? -1n : 1n;
    var r2 = radiusSquared(circle);
    var start = other.anchor || other.origin;
    var origin = coordinates.get(other.circle ? circle.origin : start);
    var base, axis, divisor, discriminant, root;
    if (other.circle) {
      // Project onto the line of centres. Branch zero lies clockwise
      // from the direction between the first and second centres.
      var centres = difference(other.origin, circle.origin);
      var distance = evidence.centresSquared;
      var d2 = distance ? distance[0] * (unit / distance[1]) * unit : dot(centres, centres);
      if (!d2) return [NaN, NaN];
      if (contact) return existing(contact);
      var projection = d2 + r2 - radiusSquared(other);
      discriminant = 4n * d2 * r2 - projection * projection;
      var proven = distance && circle.squared && other.squared;
      if (proven && !discriminant) {
        evidence.onAxis = true;
        if (shared.length) return existing(shared[0]);
      }
      // A common point fixes both roots. The signed side selects its
      // branch, and reflection in the line of centres gives the other.
      for (var point of shared) {
        var delta = difference(point,circle.origin);
        if (sign * cross(centres,delta) <= 0n) return existing(point);
      }
      if (proven && discriminant >= 0n) {
        root = circleRoot(evidence.expression(circle.origin),evidence.expression(other.origin),
          projection,2n*d2,discriminant,sign);
      }
      if (!proven) {
        root = secantRoot(circle,other,evidence,null,sign);
        if (root === null) return [NaN, NaN];
        if (root) return rootPair(root,evidence);
      }
      if (!root && shared.length) {
        // Reuse the original chord projection with a proven baseline.
        // Re-projecting an approximated root compounds its denominator.
        var alongCentres = distance ? projection : 2n * dot(centres,delta);
        return origin.map(function (value,i) {
          return fraction((value - delta[i]) * d2 + alongCentres * centres[i],unit * d2);
        });
      }
      divisor = 2n * d2;
      if (discriminant < 0n) return [NaN, NaN];
      base = [projection * centres[0], projection * centres[1]];
      axis = [centres[1], -centres[0]];
    } else {
      // The two line parameters are (along ± sqrt(discriminant)) / divisor.
      axis = direction(other);
      divisor = dot(axis, axis);
      if (!divisor) return [NaN, NaN];
      if (contact) {
        if (other.segment && dot(difference(contact,other.a),difference(contact,other.b)) > 0n) {
          return [NaN, NaN];
        }
        return existing(contact);
      }
      // Branch zero is forward of the centre's projection on the line.
      for (var known of shared) {
        if (sign * dot(axis,difference(known,circle.origin)) < 0n) continue;
        return outside(other,known) ? [NaN, NaN] : existing(known);
      }
      var offset = difference(circle.origin, start);
      if (radial) {
        var reflectedRoot = secantRoot(circle,other,evidence,axis,sign);
        if (reflectedRoot) return rootPair(reflectedRoot,evidence);
        // P = centre + r * v / |v|. The other endpoint reflects v
        // across the chord normal, keeping the radical until final rounding.
        var v = dot(difference(circle.origin,other.origin),radial) > 0n ? [-radial[0],-radial[1]] : radial;
        var projection = dot(v,axis);
        if (sign * projection >= 0n) return existing(other.origin);
        var squared = dot(v,v);
        return coordinates.get(circle.origin).map(function (centre,i) {
          var reflected = v[i] * divisor - 2n * projection * axis[i];
          return coordinate(centre * squared * divisor, reflected, r2 * squared, unit * squared * divisor, evidence);
        });
      }
      var along = dot(offset, axis);
      var normal = cross(evidence.parallel ? difference(evidence.parallel,start) : offset, axis);
      // A known endpoint is an exact root of the line parameter equation.
      // Recover the other root by reflection about the projection instead
      // of squaring rounded coordinates to rediscover the known root.
      var startOnCircle = circle.points.has(other.origin);
      var endOnCircle = !other.base && circle.points.has(other.b);
      if (startOnCircle && endOnCircle) {
        var endpoint = index ? other.origin : other.b;
        return existing(endpoint);
      }
      // Parameters are measured from the support origin. A chord's
      // origin need not coincide with either end of the segment.
      var lower = other.anchor ? dot(axis,difference(other.a,start)) : 0n;
      var upper = other.anchor ? dot(axis,difference(other.b,start)) : divisor;
      if (startOnCircle || endOnCircle) {
        var halfChord = along - (endOnCircle ? upper : lower);
        discriminant = halfChord * halfChord;
      } else discriminant = r2 * divisor - normal * normal;
      if (!evidence.exact) {
        root = lineRoot(evidence.expression(circle.origin),evidence.expression(start),other,axis,circle.squared,sign);
        if (root === undefined) root = secantRoot(circle,other,evidence,axis,sign);
      }
      if (root === null || (discriminant < 0n && (!root || other.segment))) return [NaN, NaN];
      if (other.segment && (!nonnegative(along - lower, sign, discriminant) ||
          !nonnegative(upper - along, -sign, discriminant))) return [NaN, NaN];
      base = [along * axis[0], along * axis[1]];
    }
    if (root) return rootPair(root,evidence);
    if (evidence.exact) {
      evidence.root = {
        base:origin.map(function (value,i) { return value*divisor + base[i]; }),
        axis:axis.map(function (value) { return sign*value; }),
        square:discriminant, scale:divisor*unit
      };
    }
    return origin.map(function (value, i) {
      return coordinate(value * divisor + base[i], sign * axis[i], discriminant, divisor * unit, evidence);
    });
  }
  if (first.circle) return intersectCircle(first, second);
  if (second.circle) return intersectCircle(second, first);
  // Rebuilding a line through two of its points preserves its support.
  // Coincident supports do not define a unique crossing, even if one
  // rounded endpoint would give the rebuilt line a slightly different slope.
  // Perpendiculars to either representation inherit parallel directions.
  if (first.axis === second.axis && first.normal === second.normal) return [NaN, NaN];
  var u = direction(first), v = direction(second);
  var start = first.anchor || first.origin;
  var delta = difference(second.anchor || second.origin, start);
  // Solve the two support equations with a positive
  // common denominator so the inclusive segment tests stay exact.
  var determinant = cross(u, v);
  if (!determinant) return [NaN, NaN];
  // Only a non-parallel pair has a unique shared point. Membership of
  // both infinite supports does not imply membership of either segment.
  if (shared.length) {
    if (!evidence.exact && parallelSupports(first,second,evidence.expression)) return [NaN, NaN];
    var point = shared[0];
    if (outside(first,point) || outside(second,point)) return [NaN, NaN];
    return existing(point);
  }
  var sign = determinant < 0n ? -1n : 1n;
  var denominator = sign * determinant;
  var t = sign * cross(delta, v), s = sign * cross(delta, u);
  function beyond(line,axis,parameter) {
    if (!line.segment) return false;
    if (!line.anchor) return parameter < 0n || parameter > denominator;
    var position = parameter * dot(axis,axis);
    return position < denominator * dot(axis,difference(line.a,line.anchor)) ||
      position > denominator * dot(axis,difference(line.b,line.anchor));
  }
  if (beyond(first,u,t) || beyond(second,v,s)) return [NaN, NaN];
  if (!evidence.exact) {
    var root = lineIntersection(first,second,evidence.expression);
    if (root === null) return [NaN, NaN];
    if (root) return rootPair(root,evidence);
  }
  var scale = denominator * unit;
  var origin = coordinates.get(start);
  return u.map(function (component, i) {
    var numerator = origin[i] * denominator + t * component;
    return fraction(numerator,scale);
  });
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
    var elements = Object.create(null), curves = Object.create(null), readings = [];
    var pointSelect = null, pointX = null, pointY = null;
    var inputs = [], snapshot, expression, results = new Map(), derived = new WeakMap();
    // Rebuild exact rational coordinates and proven incidences together
    // after an input changes. Never infer incidence from display positions.
    function refreshSupports() {
      var current = inputs.map(function (p) { return [p.X(), p.Y()]; });
      if (snapshot && current.length === snapshot.length && current.every(function (pair, i) {
        return pair[0] === snapshot[i][0] && pair[1] === snapshot[i][1];
      })) return;
      var exact = exactCoordinates(inputs);
      if (!exact) return;
      snapshot = current;
      var model = rebuildSupports(spec.objects,elements,curves,exact,function (first,second,index,evidence,point) {
        var pair = crossing(first,second,index,derived,evidence);
        if (!pair.map(displayCoordinate).every(Number.isFinite)) pair = [NaN, NaN];
        if (point) derived.set(point,pair);
        return pair;
      });
      results = model.results;
      expression = model.expression;
    }
    function commonLine(pts) {
      return Object.values(curves).find(function (curve) {
        return !curve.circle && pts.every(function (point) { return curve.points.has(point); });
      });
    }
    function measurementValue(o) {
      var pts = parents(o).map(function (id) { return elements[id]; });
      var value;
      try {
        var right = false;
        if (o.measure === 'angle') {
          var first = commonLine(pts.slice(0,2));
          var second = commonLine(pts.slice(1));
          right = first && second && first.axis === second.axis && first.normal !== second.normal;
        }
        value = measureConstruction(pts, o.measure, derived, commonLine(pts), right, expression);
      } catch (error) {
        // Invalid dependent coordinates and unrepresentable measurements can
        // recover on the next movement without breaking board listeners.
        return o.measure === 'angle' ? 'Undefined angle' : 'Undefined';
      }
      if (!Number.isFinite(value)) return 'Undefined';
      var angle = o.measure === 'angle';
      var reading = value.toFixed(angle ? 2 : 3);
      // A nonzero measurement must not look like a coincident point or zero
      // area. Keep ordinary fixed precision and retain small significant digits.
      if (value !== 0 && Number(reading) === 0) reading = String(Number(value.toPrecision(6)));
      if (angle && value < 180 && Number(reading) === 180) reading = '>179.99';
      return reading + (angle ? '°' : '');
    }
    function updateMeasurements() {
      refreshSupports();
      // JSXGraph gives an ideal point finite direction coordinates but zero
      // homogeneous weight. Its descendants may appear finite as well.
      // Parents precede children, so one pass also restores valid branches.
      var invalid = new Set();
      spec.objects.forEach(function (o) {
        var point = elements[o.id];
        if (parents(o).some(function (id) { return invalid.has(id); }) ||
            (o.type === 'intersection' && (!point.coords.usrCoords[0] ||
              !Number.isFinite(point.X()) || !Number.isFinite(point.Y())))) invalid.add(o.id);
      });
      readings.forEach(function (reading) {
        var o = reading.object;
        reading.output.textContent = invalid.has(o.id) ?
          (o.measure === 'angle' ? 'Undefined angle' : 'Undefined') : measurementValue(o);
      });
      syncPointInputs();
    }
    function syncPointInputs() {
      if (!pointSelect) return;
      var point = elements[pointSelect.value];
      if (!point) return;
      if (document.activeElement !== pointX) pointX.value = String(point.X());
      if (document.activeElement !== pointY) pointY.value = String(point.Y());
    }
    var measurementNames = new Map();
    spec.objects.forEach(function (o) {
      if (o.type !== 'measurement') return;
      var label = o.label || o.id;
      measurementNames.set(label, (measurementNames.get(label) || 0) + 1);
    });
    spec.objects.forEach(function (o) {
      var p = o.points || [];
      snapshot = null;
      if (o.type === 'point' || o.type === 'freePoint') {
        elements[o.id] = board.create('point', [o.x, o.y], { name:o.label || o.id, fixed:o.type === 'point' });
        inputs.push(elements[o.id]);
      } else if (o.type === 'segment' || o.type === 'line') {
        var a = elements[p[0]], b = elements[p[1]];
        curves[o.id] = { origin:a, a, b, turns:0, segment:o.type === 'segment' };
        elements[o.id] = board.create(o.type, [a, b]);
      }
      else if (o.type === 'circle') {
        var centre = elements[o.center], through = elements[o.through];
        curves[o.id] = { origin:centre, a:centre, b:through, circle:true };
        elements[o.id] = board.create('circle', [centre, through]);
      }
      else if (o.type === 'intersection') {
        // The dependency pass computes all roots from one live snapshot.
        // JSXGraph may request a coordinate before this point is registered.
        var point = board.create('point', [function () {
          refreshSupports();
          return results.get(o).map(displayCoordinate);
        }], { name:o.label || o.id, fixed:true });
        derived.set(point,results.get(o));
        snapshot = null;
        elements[o.first].addChild(point);
        elements[o.second].addChild(point);
        elements[o.id] = point;
      }
      else if (o.type === 'perpendicular') {
        var base = curves[o.line];
        var anchor = elements[o.point];
        curves[o.id] = { origin:anchor, base:base,
          a:base.a, b:base.b, turns:(base.turns + 1) % 4 };
        elements[o.id] = board.create('perpendicular', [elements[o.line], elements[o.point]]);
      }
      else if (o.type === 'measurement') {
        var row = node('div');
        row.style.cssText = 'overflow-wrap:anywhere;word-break:break-word';
        var title = o.label || o.id;
        if (measurementNames.get(title) > 1) title += ' (' + o.id + ')';
        var label = node('strong', title);
        label.style.cssText = 'overflow-wrap:anywhere;word-break:break-word';
        var output = node('output');
        output.setAttribute('aria-label', title + ' measurement');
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
        var x = coordinateNumber(xText), y = coordinateNumber(yText);
        if (x === null || y === null) {
          status.textContent = 'Enter coordinates representable without losing decimal precision.';
          return false;
        }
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
