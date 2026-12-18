import { node, button } from './answer-view.js';
import { evaluate } from './answer-expression.js';
import { runCalculation } from './answer-calculation.js';

function matrix(value) {
  if (!Array.isArray(value) || !value.length || value.length > 16 ||
      !value.every(function (row) {
        return Array.isArray(row) && row.length > 0 && row.length <= 16 &&
          row.length === value[0].length && row.every(Number.isFinite);
      })) throw new Error('Invalid matrix');
  return value;
}

function multiply(a, b) {
  if (a[0].length !== b.length) throw new Error('Incompatible dimensions');
  return matrix(a.map(function (row) {
    return b[0].map(function (_, j) {
      return row.reduce(function (sum, value, i) { return sum + value * b[i][j]; }, 0);
    });
  }));
}

export async function render(root, spec) {
  if (spec.variables && (Object.hasOwn(spec.variables, 'pi') || Object.hasOwn(spec.variables, 'e'))) throw Error('Reserved variable');
  if (spec.kind === 'geometry' && Array.isArray(spec.objects)) return (await import('./academic-geometry.js')).renderGeometry(root, spec);
  if (spec.derivative !== undefined || spec.matrix !== undefined || spec.from !== undefined || spec.complex !== undefined) {
    var result = await runCalculation('math', spec, root.previewController?.signal);
    root.appendChild(node('output', result));
    return spec.derivative !== undefined ? 'Symbolic derivative' : spec.matrix !== undefined ? 'Matrix operation' : spec.from !== undefined ? 'Unit conversion' : 'Complex arithmetic';
  }
  if (spec.kind === 'geometry') return spec.radius !== undefined ? circle(root, spec.radius) : triangle(root, spec.points);
  if (spec.polynomial !== undefined) return derivative(root, spec.polynomial);
  if (spec.a !== undefined) {
    var result = multiply(matrix(spec.a), matrix(spec.b));
    root.appendChild(node('pre', result.map(function (row) { return row.join('\t'); }).join('\n')));
    return 'Matrix product';
  }
  var n = evaluate(spec.expression, spec.variables);
  root.appendChild(node('output', spec.expression + ' = ' + n));
  return 'Calculation';
}

function triangle(root, points) {
  if (!Array.isArray(points) || points.length !== 3 || !points.every(function (p) {
    return Array.isArray(p) && p.length === 2 && p.every(function (n) {
      return Number.isFinite(n) && n >= 0 && n <= 100;
    });
  })) throw new Error('Invalid vertices');
  var initial = JSON.stringify(points);
  var canvas = node('canvas');
  canvas.width = canvas.height = 600;
  canvas.style.cssText = 'width:min(100%,320px);display:block;touch-action:none;margin:auto';
  canvas.setAttribute('aria-label', 'Drag vertices or use the coordinate controls');
  var ctx = canvas.getContext('2d');
  var output = node('output');
  var inputs = [];
  root.append(canvas, output);
  function draw() {
    var a = points[0], b = points[1], c = points[2];
    var area = Math.abs((b[0]-a[0])*(c[1]-a[1]) - (c[0]-a[0])*(b[1]-a[1])) / 2;
    ctx.clearRect(0, 0, 600, 600);
    ctx.strokeStyle = ctx.fillStyle = '#568ada';
    ctx.lineWidth = 4;
    ctx.font = 'bold 24px system-ui';
    ctx.beginPath();
    var angles = points.map(function (p, i) {
      var x = p[0]*5+50, y = 550-p[1]*5;
      ctx.lineTo(x, y);
      ctx.fillRect(x-9, y-9, 18, 18);
      ctx.fillText('ABC'[i], x+14, y);
      var q = points[(i+1)%3], r = points[(i+2)%3];
      var dot = (q[0]-p[0])*(r[0]-p[0]) + (q[1]-p[1])*(r[1]-p[1]);
      return 'ABC'[i] + ' ' + (Math.atan2(2*area,dot)*180/Math.PI).toFixed(1) + '°';
    });
    ctx.closePath();
    ctx.stroke();
    output.textContent = 'Area ' + Number(area.toFixed(4)) + ' · ' + (area ? angles.join(' · ') : 'Degenerate triangle');
    inputs.forEach(function (input, i) { input.value = points[Math.floor(i/2)][i%2]; });
  }
  points.forEach(function (p, i) {
    var row = node('div');
    p.forEach(function (_, j) {
      var label = node('label', 'ABC'[i] + 'xy'[j]);
      var input = node('input');
      input.type = 'range';
      input.step = 'any';
      input.addEventListener('input', function () { points[i][j] = input.valueAsNumber; draw(); });
      inputs.push(input);
      label.appendChild(input);
      row.appendChild(label);
    });
    root.appendChild(row);
  });
  var drag = -1;
  function position(event) {
    var box = canvas.getBoundingClientRect();
    return [(event.clientX-box.left)*120/box.width-10, 110-(event.clientY-box.top)*120/box.height];
  }
  canvas.onpointerdown = function (event) {
    var v = position(event);
    drag = points.findIndex(function (p) { return Math.hypot(p[0]-v[0],p[1]-v[1]) < 7; });
    if (drag >= 0) canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointermove = function (event) {
    if (drag < 0 || !canvas.hasPointerCapture(event.pointerId)) return;
    points[drag] = position(event).map(function (n) { return Math.max(0,Math.min(100,Math.round(n))); });
    draw();
  };
  canvas.onlostpointercapture = function () { drag = -1; };
  root.appendChild(button('Reset triangle', function () { points = JSON.parse(initial); draw(); }));
  draw();
  return 'Interactive triangle';
}

function circle(root, radius) {
  if (!Number.isFinite(radius) || radius < 1 || radius > 100) throw new Error('Invalid radius');
  var canvas = node('canvas');
  canvas.width = canvas.height = 480;
  canvas.style.cssText = 'width:min(100%,280px);display:block;touch-action:none;margin:auto';
  canvas.setAttribute('aria-label', 'Drag to resize the circle or use the radius slider');
  var ctx = canvas.getContext('2d');
  var label = node('label', 'Radius');
  var input = node('input');
  input.type = 'range';
  input.min = 1;
  input.max = 100;
  input.step = 'any';
  input.value = radius;
  label.appendChild(input);
  var output = node('output');
  function draw() {
    var r = input.valueAsNumber;
    ctx.clearRect(0,0,480,480);
    ctx.strokeStyle = ctx.fillStyle = '#568ada';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(240,240,r*2,0,2*Math.PI);
    ctx.lineTo(240,240);
    ctx.stroke();
    ctx.fillRect(232+r*2,232,16,16);
    output.textContent = 'r = ' + r + ' · Area ≈ ' + (Math.PI*r*r).toFixed(2) +
      ' · Circumference ≈ ' + (2*Math.PI*r).toFixed(2);
  }
  function resize(event) {
    if (!canvas.hasPointerCapture(event.pointerId)) return;
    var box = canvas.getBoundingClientRect();
    var x = (event.clientX-box.left)*240/box.width-120;
    var y = (event.clientY-box.top)*240/box.height-120;
    input.value = Math.round(Math.hypot(x,y));
    draw();
  }
  canvas.onpointerdown = function (event) {
    canvas.setPointerCapture(event.pointerId);
    resize(event);
  };
  canvas.onpointermove = resize;
  input.oninput = draw;
  root.append(canvas, label, button('Reset circle', function () { input.value = radius; draw(); }), node('br'), output);
  draw();
  return 'Interactive circle';
}

function derivative(root, coefficients) {
  if (!Array.isArray(coefficients) || !coefficients.length || coefficients.length > 25 ||
      !coefficients.every(function (n) { return Number.isFinite(n) && Math.abs(n) <= 1e9; })) throw new Error('Invalid polynomial');
  function polynomial(values) {
    var terms = [];
    for (var i = values.length - 1; i >= 0; i--) {
      var n = values[i];
      if (!n) continue;
      var sign = n < 0 ? (terms.length ? ' − ' : '−') : (terms.length ? ' + ' : '');
      var factor = i && Math.abs(n) === 1 ? '' : String(Math.abs(n));
      terms.push(sign + factor + (i ? 'x' : '') + (i > 1 ? '^' + i : ''));
    }
    return terms.join('') || '0';
  }
  var diff = coefficients.slice(1).map(function (n,i) { return n*(i+1); });
  root.append(node('p','f(x) = ' + polynomial(coefficients)),node('output','f′(x) = ' + polynomial(diff)));
  return 'Polynomial derivative';
}
