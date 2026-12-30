import { declare, json } from '../descriptor.js';

export default declare('geojson', 'Geographic features', json('type'),
    function () { return import('../../answer-geojson.js'); }, { filename: 'map.geojson', selection: 'feature', bindings: ['cases'], limits: { features: 200, points: 5000, shapes: 500, layers: 12 } });
