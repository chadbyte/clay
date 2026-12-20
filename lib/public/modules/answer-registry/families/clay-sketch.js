import { declare } from '../descriptor.js';

export default declare('clay-sketch', 'Salt wireframes', { format: 'salt' }, null,
    { aliases: ['plantuml','puml','salt'], limits: { characters: 100000 }, actions: ['source','workbench'] });
