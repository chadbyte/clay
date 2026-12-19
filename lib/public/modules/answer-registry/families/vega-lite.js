import { declare, json } from '../descriptor.js';

export default declare('vega-lite', 'Inline two-axis charts', { ...json('title data mark encoding'), additionalProperties:false },
    function () { return import('../../answer-chart.js'); }, { filename: 'chart.vl.json', jobs: {
      chart: async function (input) { return (await import('../../answer-chart-data.js')).compute(input); }
    }, selection: 'datum', bindings: ['cases','data.values'], limits: { rows: 500 } });
