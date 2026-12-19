import { declare, hostLimits } from '../descriptor.js';

export default declare('mermaid', 'Diagrams', { format: 'mermaid' }, null,
    { limits: { characters: 100000, milliseconds: hostLimits.milliseconds, elements: hostLimits.elements, svgCharacters: 8388608 }, actions: ['expand'] });
