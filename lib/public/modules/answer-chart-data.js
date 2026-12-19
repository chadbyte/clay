import { compile, parse } from '../vendor/answer-charts.js';

// Only receive projected rows and encodings built by Clay's chart adapters.
export function compute(input) {
  var rows = input.rows, options = input.options;
  if (!Array.isArray(rows) || !rows.length || rows.length > 500) throw Error('Invalid series');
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
