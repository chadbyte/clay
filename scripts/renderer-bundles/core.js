module.exports = function (bundle) {
  bundle('charts', "export { compile } from 'vega-lite'; export { View, parse } from 'vega'; export { expressionInterpreter } from 'vega-interpreter';", 'Vega-Lite');
  bundle('graphviz', "export { Graph, layout } from '@dagrejs/dagre';", 'graphviz');
  bundle('three', "export { BufferGeometry, Float32BufferAttribute, DoubleSide, Box3, Vector3, Scene, Group, OrthographicCamera, Mesh, MeshLambertMaterial, AmbientLight, DirectionalLight, BoxGeometry, SphereGeometry, CylinderGeometry } from 'three'; export { SVGRenderer } from 'three/examples/jsm/renderers/SVGRenderer.js';", 'three');
  bundle('abc', "export { default as renderAbc } from 'abcjs/src/api/abc_tunebook_svg.js';", 'abc');
  bundle('smiles', "export { default as Drawer } from './node_modules/smiles-drawer/src/SvgDrawer.js'; export { default as Parser } from './node_modules/smiles-drawer/src/ParserWrapper.ts';", 'smiles');
  bundle('layouts', "export { sankey, sankeyLinkHorizontal } from 'd3-sankey'; export { contours } from 'd3-contour';", 'D3 layouts');
};
