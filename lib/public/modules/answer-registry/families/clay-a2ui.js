import { declare } from '../descriptor.js';

export default declare('clay-a2ui', 'Local interactive controls', { format: 'a2ui', version: '1.0' }, null,
    { reference: 'bindings', limits: { characters: 100000, perMessage: 3 }, actions: ['source'] });
