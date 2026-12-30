import { declare } from '../descriptor.js';

export default declare('clay-svg', 'Static vector shapes', { format: 'svg' },
    function () { return import('../../answer-svg.js'); }, { filename: 'drawing.svg' });
