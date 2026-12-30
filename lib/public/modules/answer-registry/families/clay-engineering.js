import { declare, json, hostLimits } from '../descriptor.js';

export default declare('clay-engineering', 'Circuits, timing, solids, GIS and astronomy',
    json('kind', 'timing circuit gis sky fits planets cad crystal'),
    function () { return import('../../engineering-index.js'); },
    { jobs: {
      fits: {
        peak: hostLimits.imageBytes * 2,
        measure: function (data) {
          if (!(data?.pixels instanceof Float64Array) || data.pixels.buffer.byteLength > hostLimits.imageBytes ||
              !Number.isInteger(data.width) || !Number.isInteger(data.height) ||
              data.width < 1 || data.height < 1 || data.width > 1024 || data.height > 1024 ||
              data.width * data.height !== data.pixels.length) throw Error('Invalid image');
          return data.pixels.buffer.byteLength * 1.5;
        },
        transfer: function (data) { return [data.pixels.buffer]; },
        run: async function (input) { return (await import('../../engineering-fits-data.js')).decode(input.base64, input.hdu); }
      }
    }, selection: 'part', bindings: ['cases','cad.parts.size'], reference: 'engineering',
      limits: { signals:16, samples:96, wires:160, components:48, parts:12, sites:12,
        layers:12, pointsPerLayer:300, skyObjects:200, bodies:10, fitsBytes:1048576 } });
