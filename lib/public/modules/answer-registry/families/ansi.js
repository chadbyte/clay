import { declare } from '../descriptor.js';

export default declare('ansi', 'Terminal art', { format: 'text' },
    function () { return import('../../answer-ansi.js'); }, { aliases: ['ascii-art','ascii'], filename: 'art.txt' });
