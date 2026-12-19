import { compile, parse } from '../vendor/answer-charts.js';
import { compile as compileExpression } from './answer-expression.js';
import { sampleCurve } from './answer-sampling.js';

// Sample inside the worker under the sampler's own evaluation limit.
// Only the function adapter supplies a formula and the literal line mark.
function curve(spec) {
  if (spec.parameters && ['x','pi','e'].some(function (key) {
    return Object.hasOwn(spec.parameters,key);
  })) throw Error('Reserved plot parameter');
  var fn = compileExpression(spec.expression);
  return sampleCurve(function (x) {
    var y = fn({ ...spec.parameters, x: x });
    if (Math.abs(y) > 1e9) throw Error('Invalid plot');
    return y;
  }, spec.min, spec.max, function (low, high) {
    return fn.bounds({ ...spec.parameters, x: [low, high] });
  });
}

// A sequential colour scale multiplies by the reciprocal span. When that
// overflows, normalise only the colours and retain the original readings.
function heatmap(rows, encoding) {
  var values = rows.map(function (row) { return row.value; });
  var low = Math.min(...values), high = Math.max(...values);
  var span = high - low;
  if (!span || Number.isFinite(1 / span)) return;
  rows.forEach(function (row) {
    row.shade = (row.value - low) / span;
    row.reading = 'x: ' + row.x + '; y: ' + row.y + '; value: ' + row.value;
  });
  encoding.description = { field: 'reading', type: 'nominal' };
  encoding.color = {
    field: 'shade', type: 'quantitative', title: 'value',
    legend: {
      values: [0, 1],
      description: 'Gradient legend for values from ' + low + ' to ' + high,
      labelExpr: 'datum.value ? "' + high + '" : "' + low + '"'
    }
  };
}

export function compute(input) {
  var rows = input.rows, options = input.options;
  if (options.mark === 'line' && !Array.isArray(rows)) rows = curve(rows);
  else if (!Array.isArray(rows) || !rows.length || rows.length > 500) throw Error('Invalid series');
  if (options.mark === 'rect' && options.encoding.color) heatmap(rows, options.encoding);
  var axisStyle = { labelFontSize: 13, titleFontSize: 13, labelColor: 'currentColor', titleColor: 'currentColor', gridColor: 'currentColor', gridOpacity: 0.12, labelLimit: 95 };
  // Allow room for full numeric readings before Vega measures overlaps.
  var numericAxis = { labelLimit: 220 };
  var chart = compile(Object.assign({}, options, {
    width: 480, height: 228, background: 'transparent', data: { values: rows },
    config: { axis: axisStyle, axisQuantitative: numericAxis, legend: { labelLimit: 220, labelColor: 'currentColor', titleColor: 'currentColor' },
      boxplot: { rule: { color: 'currentColor' } }, view: { stroke: null } }
  })).spec;
  // At subnormal scales the reciprocal tick step can overflow. Show the
  // actual scale endpoints in that case and let Vega choose ticks otherwise.
  (chart.axes || []).forEach(function (axis) {
    if (axis.values || !['x', 'y'].includes(axis.scale) ||
        options.encoding[axis.scale]?.type !== 'quantitative') return;
    var domain = axis.scale === 'x' ? "domain('x')" : "domain('y')";
    var span = 'span(' + domain + ')';
    axis.values = { signal: span + ' > 0 && ' + span + ' < 1e-306 ? ' + domain + ' : null' };
  });
  return parse(chart, null, { ast:true });
}
