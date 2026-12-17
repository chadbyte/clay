import { runCalculation } from './answer-calculation.js';
import { reserveCanvas } from './answer-registry/resources.js';
import { Graph } from '../vendor/answer-graphviz.js';

// Accept only directed chains and standalone IDs. Layout uses internal IDs.
function parse(source, ctx) {
  var match = /^\s*digraph\s*(?:([a-z_]\w*)\s*)?\{([^{}]*)\}\s*$/i.exec(source);
  if (!match) throw new Error('Expected a directed graph');
  var graph = new Graph().setGraph({ marginx: 10, marginy: 10, nodesep: 20, ranksep: 34 });
  var ids = new Map();
  var token = /\s*(?:"([^"\n\\]{1,64})"|([a-z_]\w{0,63}|\d{1,64})|(->)|(;))/iy;
  var prev, edge = false, pos = 0;
  var body = match[2].trim();
  while (pos < body.length) {
    var part = token.exec(body);
    if (!part || (edge && (part[3] || part[4]))) throw new Error('Unsupported DOT');
    pos = token.lastIndex;
    if (part[4]) { prev = null; continue; }
    if (part[3]) {
      if (!prev) throw new Error('Missing node');
      edge = true;
      continue;
    }
    if (prev && !edge && !/^\s/.test(part[0])) throw new Error('Missing separator');
    var label = part[1] || part[2];
    if (!ids.has(label)) {
      var id = 'n' + ids.size;
      ids.set(label, id);
      graph.setNode(id, { label: label, width: Math.ceil(ctx.measureText(label).width) + 24, height: 32 });
    }
    if (edge) graph.setEdge(prev, ids.get(label), {});
    prev = ids.get(label);
    edge = false;
    if (ids.size > 100 || graph.edgeCount() > 150) throw new Error('Graph too large');
  }
  if (!ids.size || edge) throw new Error('Incomplete graph');
  return { graph: graph, title: match[1] || 'Dependencies' };
}

export async function render(root, source, signal) {
  var canvas = document.createElement('canvas');
  var ctx = canvas.getContext('2d');
  var font = '13px system-ui';
  ctx.font = font;
  var data = parse(source, ctx);
  var graph = data.graph;
  var size = graph.graph();
  if (size.width === undefined) {
    var ids = graph.nodes();
    var edges = graph.edges();
    var positions = await runCalculation('layout', {
      options:size,
      nodes:ids.map(function (id) { return [id, graph.node(id).width]; }),
      edges:edges.map(function (edge) { return [edge.v, edge.w]; })
    }, signal);
    size = positions.size;
    ids.forEach(function (id, i) {
      var item = graph.node(id);
      item.x = positions.nodes[i].x;
      item.y = positions.nodes[i].y;
    });
    edges.forEach(function (key, i) { graph.edge(key).points = positions.lines[i]; });
  }
  if (size.width > 8192 || size.height > 8192 || size.width * size.height > 8000000) throw new Error('Layout too large');
  reserveCanvas(signal, canvas, Math.ceil(size.width), Math.ceil(size.height));
  canvas.width = Math.ceil(size.width);
  canvas.height = Math.ceil(size.height);
  canvas.setAttribute('aria-label', data.title);
  canvas.setAttribute('role', 'img');
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ctx.strokeStyle = '#8191a8';
  graph.edges().forEach(function (key) {
    var points = graph.edge(key).points;
    ctx.beginPath();
    points.forEach(function (point) { ctx.lineTo(point.x, point.y); });
    ctx.stroke();
    var end = points.at(-1), tail = points.at(-2);
    ctx.save();
    ctx.translate(end.x, end.y);
    ctx.rotate(Math.atan2(end.y - tail.y, end.x - tail.x));
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(-8, -4); ctx.lineTo(-8, 4);
    ctx.fill();
    ctx.restore();
  });
  graph.nodes().forEach(function (id) {
    var item = graph.node(id);
    ctx.fillStyle = '#dae6f9';
    ctx.beginPath();
    ctx.roundRect(item.x - item.width / 2, item.y - 16, item.width, 32, 6);
    ctx.fill();
    ctx.fillStyle = '#223653';
    ctx.fillText(item.label, item.x, item.y);
  });
  root.appendChild(canvas);
  return data.title;
}
