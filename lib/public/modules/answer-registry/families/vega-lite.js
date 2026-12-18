import { declare, json } from '../descriptor.js';

export default declare('vega-lite', 'Inline two-axis charts', json('title data mark encoding'),
    function () { return import('../../answer-chart.js'); }, { filename: 'chart.vl.json', bindings: ['cases','data.values'], limits: { rows: 500 } });
