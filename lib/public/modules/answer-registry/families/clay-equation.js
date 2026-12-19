import { declare, json } from '../descriptor.js';

export default declare('clay-equation', 'Evaluate a bounded arithmetic expression', json('expression'),
    function () { return import('../../answer-equation.js'); }, { bindings: ['cases','variables'], reference: 'plots', limits: { expression: 256, variables: 32 } });
