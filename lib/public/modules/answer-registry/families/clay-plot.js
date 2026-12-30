import { declare, json } from '../descriptor.js';

export default declare('clay-plot', 'Scientific and statistical plots',
    json('title kind', 'function histogram box interval heatmap vector sankey contour surface scatter3d'),
    function () { return import('../../answer-plot.js'); }, { bindings: ['cases','function.parameters'], reference: 'plots' });
