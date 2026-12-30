import { declare, json } from '../descriptor.js';

export default declare('clay-parallel', 'Compare aligned passages', json('title rows'),
    function () { return import('../../answer-parallel.js'); }, { selection: 'passage', bindings: ['cases'], reference: 'basic', limits: { rows: 100 } });
