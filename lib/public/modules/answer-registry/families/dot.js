import { declare } from '../descriptor.js';

export default declare('dot', 'Directed dependencies', { format: 'dot' },
    function () { return import('../../answer-graphviz.js'); }, { aliases: ['graphviz'], jobs: {
      layout: async function (input) { return (await import('../../answer-layout-data.js')).position(input); }
    }, bindings: ['cases'], filename: 'dependencies.dot' });
