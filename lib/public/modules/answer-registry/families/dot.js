import { declare } from '../descriptor.js';

export default declare('dot', 'Directed dependencies', { format: 'dot' },
    function () { return import('../../answer-graphviz.js'); }, { aliases: ['graphviz'], bindings: ['cases'], filename: 'dependencies.dot' });
