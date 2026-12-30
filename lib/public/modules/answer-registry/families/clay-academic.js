import { declare, json } from '../descriptor.js';

export default declare('clay-academic', 'Calculation, construction, reading and scientific data',
    json('kind', 'math geometry citation text structure sequence reaction'),
    function () { return import('../../academic-index.js'); },
    { jobs: {
      math: async function (input) { return (await import('../../academic-calculation.js')).compute(input); },
      citation: async function (input) { return (await import('../../academic-citation-compute.js')).compute(input); }
    }, bindings: ['cases','math.variables','geometry.radius'], reference: 'academic' });
