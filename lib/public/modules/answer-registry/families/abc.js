import { declare } from '../descriptor.js';

export default declare('abc', 'One ABC tune', { format: 'abc' },
    function () { return import('../../answer-abc.js'); }, { aliases: ['abc-notation'], filename: 'score.abc', limits: { characters: 2000, notes: 400 } });
