import { Graph, layout } from '../vendor/answer-graphviz.js';

// Measurements come from the chat font. Only internal IDs and dimensions
// cross the worker boundary, preserving the order of the supplied arrays.
export function position(input) {
  if (input.nodes.length > 100 || input.edges.length > 150) throw Error('Graph too large');
  var graph = new Graph().setGraph(input.options);
  input.nodes.forEach(function (pair) {
    graph.setNode(pair[0], { width:pair[1], height:32 });
  });
  input.edges.forEach(function (pair) { graph.setEdge(pair[0], pair[1], {}); });
  layout(graph);
  return {
    size:graph.graph(),
    nodes:input.nodes.map(function (pair) { return graph.node(pair[0]); }),
    lines:input.edges.map(function (pair) { return graph.edge(pair[0], pair[1]).points; })
  };
}
