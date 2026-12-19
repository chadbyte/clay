import { declare, json } from '../descriptor.js';

export default declare('clay-grid', 'Searchable and sortable table', json('title columns rows'),
    function () { return import('../../answer-grid.js'); }, { filename: 'table.json', selection: 'row', bindings: ['cases','rows'], limits: { columns: 24, rows: 1000 } });
