import { compile, parse } from '../vendor/answer-charts.js';

// Only receive projected rows and encodings built by Clay's chart adapters.
export function compute(input) {
  var rows = input.rows, options = input.options;
  if (!Array.isArray(rows) || !rows.length || rows.length > 500) throw Error('Invalid series');
  var axisStyle = { labelFontSize: 13, titleFontSize: 13, labelColor: 'currentColor', titleColor: 'currentColor', gridColor: 'currentColor', gridOpacity: 0.12, labelLimit: 95 };
  var chart = compile(Object.assign({}, options, {
    width: 480, height: 228, background: 'transparent', data: { values: rows },
    config: { axis: axisStyle, legend: { labelColor: 'currentColor', titleColor: 'currentColor' },
      boxplot: { rule: { color: 'currentColor' } }, view: { stroke: null } }
  })).spec;
  return parse(chart, null, { ast:true });
}
