import { declare, json } from '../descriptor.js';

export default declare('clay-academic', 'Calculation, construction, reading and scientific data',
    json('kind', 'math geometry citation text structure sequence reaction'),
    function () { return import('../../academic-index.js'); },
    { bindings: ['cases','math.variables','geometry.radius'], reference: 'academic' });
