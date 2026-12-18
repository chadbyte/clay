import { declare, json } from '../descriptor.js';

export default declare('clay-engineering', 'Circuits, timing, solids, GIS and astronomy',
    json('kind', 'timing circuit gis sky fits planets cad crystal'),
    function () { return import('../../engineering-index.js'); },
    { jobs: {
      fits: async function (input) { return (await import('../../engineering-fits-data.js')).decode(input.base64, input.hdu); }
    }, bindings: ['cases','cad.parts.size'], reference: 'engineering',
      limits: { signals:16, samples:96, wires:160, components:48, parts:12, sites:12,
        layers:12, pointsPerLayer:300, skyObjects:200, bodies:10, fitsBytes:1048576 } });
