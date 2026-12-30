import { declare } from '../descriptor.js';

export default declare('smiles', 'Single connected molecule', { format: 'smiles', trim: true },
    function () { return import('../../answer-smiles.js'); }, { filename: 'structure.smi', limits: { characters: 160, atoms: 64, digits: 16 } });
