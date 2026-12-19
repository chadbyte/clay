import { node } from './answer-view.js';
import { add, check, figure, list, name, number, slider } from './engineering-utils.js';

function samples(row) {
  check(name(row.name).length <= 12);
  if (row.bus !== undefined) {
    check(row.bits === undefined);
    return list(row.bus, 96).map(function (value) {
      check(name(value).length <= 16);
      return value;
    });
  }
  check(typeof row.bits === 'string' && /^[01xz]{1,96}$/i.test(row.bits));
  return row.bits.toUpperCase().split('');
}

// Multiply the supplied decimal period by the sample index before formatting.
// The bounded period and 96 samples keep the exact decimal string small.
function sampleTime(period, index) {
  var parts = String(period).split('e');
  var places = (parts[0].split('.')[1] || '').length - Number(parts[1] || 0);
  var digits = String(BigInt(parts[0].replace('.', '')) * BigInt(index));
  if (places <= 0) return digits + '0'.repeat(-places);
  digits = digits.padStart(places + 1, '0');
  return (digits.slice(0, -places) + '.' + digits.slice(-places)).replace(/\.?0+$/, '');
}

export function timing(root, spec) {
  var rows = list(spec.signals, 16);
  var data = rows.map(samples);
  var cycles = data[0].length;
  check(data.every(function (values) { return values.length === cycles; }));
  function normalise(text) { return text.replace(/\s+/g, ' ').trim(); }
  var names = rows.map(function (row) { return normalise(row.name); });
  function field(text) {
    return /[,"\\]/.test(text) ? JSON.stringify(text) : text;
  }
  function reading(index, value) {
    if (value === undefined) return names[index];
    return field(names[index]) + ' ' + field(normalise(value));
  }
  // Keep trace numbers stable even if readings coincide only at a later sample.
  var repeated = new Set(names).size !== names.length;
  for (var sample = 0; sample < cycles && !repeated; sample++) {
    var labels = data.map(function (values, index) { return reading(index, values[sample]); });
    repeated = new Set(labels).size !== labels.length;
  }
  function signalLabel(index, value) {
    return reading(index, value) + (repeated ? ' (Signal ' + (index + 1) + ')' : '');
  }
  var period = spec.sampleNs === undefined ? null : number(spec.sampleNs, 1e-6, 1e9);
  var height = rows.length * 44 + 16;
  var scroll = node('div');
  scroll.className = 'engineering-signals';
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', 'Signal traces');
  root.appendChild(scroll);
  var chart = figure(scroll, 'Digital timing', height);
  var step = Math.max(20, 492 / cycles);
  var width = 148 + cycles * step;
  chart.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
  chart.setAttribute('width', width);
  chart.style.minWidth = Math.max(360, cycles * 16 + 100) + 'px';
  rows.forEach(function (row, i) {
    var base = 38 + i * 44;
    var displayName = signalLabel(i);
    var label = add(chart, 'text', { x: 8, y: base - 6, 'font-size':14 }, displayName);
    if (displayName.length > 8) {
      label.setAttribute('textLength', 116);
      label.setAttribute('lengthAdjust','spacingAndGlyphs');
    }
    var d = '';
    for (var j = 0; j < cycles; j++) {
      var x = 136 + j * step;
      var value = data[i][j];
      if (row.bus) {
        var end = j + 1;
        while (end < cycles && data[i][end] === value) end++;
        var span = (end - j) * step;
        var outline = add(chart, 'path', { d:'M' + x + ' ' + (base - 12) + 'l5 -13h' + (span - 10) +
          'l5 13 -5 12h-' + (span - 10) + 'Z', stroke:'#548bdd', fill:'none' });
        add(outline, 'title', {}, value);
        add(chart, 'text', { x:x + span/2, y:base - 7, 'text-anchor':'middle', 'font-size':13 },
          span >= value.length * 9 + 10 ? value : '…');
        j = end - 1;
      } else if (value === 'X') {
        d += 'M' + x + ' ' + base + 'l' + step + ' -25M' + x + ' ' + (base - 25) + 'l' + step + ' 25';
      } else {
        var level = base - (value === 'Z' ? 12.5 : 25 * Number(value));
        d += (j && data[i][j-1] !== 'X' ? 'L' : 'M') + x + ',' + level + 'h' + step;
      }
    }
    if (d) add(chart, 'path', { d:d, stroke:'#548bdd', 'stroke-width':2, fill:'none' });
  });
  var marker = add(chart, 'line', { y1:3, y2:height, stroke:'currentColor', opacity:0.6 });
  var out = node('output');
  function inspect(n) {
    var x = 136 + (n - 0.5) * step;
    marker.setAttribute('x1', x);
    marker.setAttribute('x2', x);
    var offset = x * chart.clientWidth / width;
    if (scroll.clientWidth && (offset < scroll.scrollLeft || offset > scroll.scrollLeft + scroll.clientWidth)) {
      scroll.scrollLeft = offset - scroll.clientWidth / 2;
    }
    var time = period ? ' · ' + sampleTime(period, n - 1) + ' ns' : '';
    out.textContent = n + time + ' · ' + names.map(function (label, i) { return signalLabel(i, data[i][n-1]); }).join(', ');
  }
  if (cycles > 1) slider(root, 'Sample', 1, cycles, 1, inspect);
  root.appendChild(out);
  inspect(1);
  return 'Digital timing';
}

// Symbols span 60 units with terminals at -30 and 30.
var symbols = {
  inductor: 'M-30 0H-20a5 5 0 0 1 10 0a5 5 0 0 1 10 0a5 5 0 0 1 10 0a5 5 0 0 1 10 0H30',
  ground: 'M-30 0H0M0 -14V14M6 -9V9M12 -4V4',
  xor: 'M-30 -10H-14M-30 10H-14M-22 -16Q-11 0 -22 16M-17 -16Q10 -16 18 0Q10 16 -17 16Q-6 0 -17 -16ZM18 0H30',
  resistor: 'M-30 0H-20l5 -8 10 16 10 -16 10 16 5 -8H30',
  capacitor: 'M-30 0H-5M-5 -14V14M5 -14V14M5 0H30',
  battery: 'M-30 0H-5M-5 -15V15M5 -8V8M5 0H30',
  diode: 'M-30 0H-10V-12L10 0L-10 12V0M10 -12V12M10 0H30',
  switch: 'M-30 0H-14L13 -14M14 0H30',
  and: 'M-30 -10H-17M-30 10H-17M-17 -16H0A16 16 0 0 1 0 16H-17ZM16 0H30',
  or: 'M-30 -10H-14M-30 10H-14M-17 -16Q10 -16 18 0Q10 16 -17 16Q-6 0 -17 -16ZM18 0H30',
  not: 'M-30 0H-14V-16L12 0L-14 16V0M12 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M20 0H30'
};

['and','or','xor'].forEach(function (gate) {
  var end = gate === 'and' ? 16 : 18;
  symbols[gate === 'xor' ? 'xnor' : 'n' + gate] = symbols[gate].replace(/H30$/, 'a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M' + (end + 8) + ' 0H30');
});

export function circuit(root, spec) {
  var svg = figure(root, 'Circuit schematic', 360);
  var layer = add(svg, 'g', { stroke: 'currentColor', 'stroke-width': 2, fill: 'none' });
  list(spec.wires, 160).forEach(function (wire) {
    check(Array.isArray(wire) && wire.length === 4);
    add(layer, 'line', { x1: number(wire[0], 0, 640), y1: number(wire[1], 0, 360),
      x2: number(wire[2], 0, 640), y2: number(wire[3], 0, 360) });
  });
  if (spec.junctions !== undefined) list(spec.junctions, 160).forEach(function (pair) {
    check(Array.isArray(pair) && pair.length === 2);
    add(layer, 'circle', { cx:number(pair[0],0,640), cy:number(pair[1],0,360), r:3, fill:'currentColor' });
  });
  var gates = new Set();
  var key = node('details');
  key.appendChild(node('summary', 'Components and connections'));
  list(spec.parts, 48).forEach(function (p) {
    check(typeof p.type === 'string' && Object.hasOwn(symbols, p.type));
    if (['and','or','xor','nand','nor','xnor','not'].includes(p.type)) gates.add(p.type);
    var x = number(p.x, 30, 610);
    var y = number(p.y, 40, 330);
    var angle = p.angle === undefined ? 0 : p.angle;
    check([0, 90, 180, 270].includes(angle));
    var shape = add(layer, 'path', { d: symbols[p.type], transform: 'translate(' + x + ',' + y + ') rotate(' + angle + ')' });
    add(shape, 'title', {}, p.type);
    key.appendChild(node('div', p.type + (p.label === undefined ? '' : ' · ' + name(p.label)) +
      ' at (' + x + ', ' + y + ') · ' + angle + '°'));
    if (p.label !== undefined) {
      var vertical = angle % 180;
      var label = name(p.label);
      var right = x > 320;
      var offset = vertical ? (right ? -22 : 22) : 0;
      var text = add(svg, 'text', { x:x + offset, y:vertical ? y : y - 22,
        'text-anchor': right ? 'end' : 'start' }, label);
      if (label.length > 23) {
        text.setAttribute('textLength', 280);
        text.setAttribute('lengthAdjust', 'spacingAndGlyphs');
      }
    }
  });
  spec.wires.forEach(function (wire) {
    key.appendChild(node('div', 'Wire (' + wire.slice(0,2).join(', ') + ') → (' + wire.slice(2).join(', ') + ')'));
  });
  (spec.junctions || []).forEach(function (pair) {
    key.appendChild(node('div', 'Junction (' + pair.join(', ') + ')'));
  });
  root.appendChild(key);
  if (gates.size) gateTable(root, Array.from(gates));
  return 'Circuit schematic';
}

// Show each gate independently. Schematic wires do not imply a netlist.
function gateTable(root, gates) {
  var details = node('details');
  var wrap = node('div');
  wrap.className = 'answer-table';
  var table = node('table');
  function row(tag, cells) {
    var tr = node('tr');
    cells.forEach(function (s) { tr.appendChild(node(tag, s)); });
    table.appendChild(tr);
  }
  var unary = gates.length === 1 && gates[0] === 'not';
  var names = gates.map(function (g) { return g === 'not' ? 'NOT A' : g.toUpperCase(); });
  row('th', (unary ? ['A'] : ['A','B']).concat(names));
  [0,1].forEach(function (a) {
    (unary ? [0] : [0,1]).forEach(function (b) {
      var values = { and:a & b, or:a | b, xor:a ^ b, nand:1-(a & b), nor:1-(a | b), xnor:1-(a ^ b), not:1-a };
      row('td', (unary ? [a] : [a,b]).concat(gates.map(function (g) { return values[g]; })));
    });
  });
  wrap.appendChild(table);
  details.append(node('summary','Individual gate truth tables'), wrap);
  root.appendChild(details);
}
