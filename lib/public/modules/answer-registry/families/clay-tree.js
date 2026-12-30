import { declare, json } from '../descriptor.js';

export default declare('clay-tree', 'Syntax and family trees', json('title kind nodes edges', 'syntax genealogy'),
    function () { return import('../../answer-graphviz.js'); }, { bindings: ['cases'], reference: 'plots', limits: { nodes: 100, edges: 150 } });
