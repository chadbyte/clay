import { runCalculation } from './answer-calculation.js';
import { reserveCanvas } from './answer-registry/resources.js';
import { Graph } from '../vendor/answer-graphviz.js';

function createGraph() {
  return new Graph().setGraph({ marginx: 10, marginy: 10, nodesep: 20, ranksep: 34 });
}

function setLabel(graph, id, ctx, label) {
  graph.setNode(id, { label: label, width: Math.ceil(ctx.measureText(label).width) + 24, height: 32 });
}

// Syntax leaves must stay in sentence order, even when siblings repeat.
// Centre each phrase over the space needed by its ordered children.
function orderedLayout(graph, children, root) {
  var height = 0;
  function measure(id) {
    var item = graph.node(id);
    var branch = children.get(id);
    item.span = branch.reduce(function (width, child) {
      return width + measure(child) + 20;
    }, -20);
    return Math.max(item.span, item.width);
  }
  function place(id, x, y) {
    var item = graph.node(id);
    item.x = x;
    item.y = y;
    height = Math.max(height, y + 26);
    var left = x - item.span / 2;
    children.get(id).forEach(function (child) {
      var next = graph.node(child);
      var width = Math.max(next.width, next.span);
      var centre = left + width / 2;
      graph.edge(id, child).points = [{ x: x, y: y + 16 }, { x: centre, y: y + 50 }];
      place(child, centre, y + 66);
      left += width + 20;
    });
  }
  var width = measure(root);
  place(root, width / 2 + 10, 26);
  graph.graph().width = width + 20;
  graph.graph().height = height;
}

function tree(spec, ctx) {
  function check(valid) {
    if (!valid) throw new Error('Invalid tree');
  }
  var syntax = spec.kind === 'syntax';
  check(syntax || spec.kind === 'genealogy');
  check(typeof spec.title === 'string' && spec.title.trim() && spec.title.length <= 80);
  check(Array.isArray(spec.nodes) && spec.nodes.length > 0 && spec.nodes.length <= 100);
  check(Array.isArray(spec.edges) && spec.edges.length <= 150);
  var graph = createGraph();
  var ids = new Map(), children = new Map(), incoming = new Map();
  spec.nodes.forEach(function (entry, index) {
    check(entry && typeof entry.id === 'string' && /^[a-z0-9_-]{1,64}$/i.test(entry.id) && !ids.has(entry.id));
    check(typeof entry.label === 'string' && entry.label.trim() && entry.label.length <= 64);
    var id = 'n' + index;
    ids.set(entry.id, id);
    children.set(id, []);
    incoming.set(id, 0);
    setLabel(graph, id, ctx, entry.label);
  });
  spec.edges.forEach(function (pair) {
    check(Array.isArray(pair) && pair.length === 2);
    var parent = ids.get(pair[0]), child = ids.get(pair[1]);
    check(parent && child && parent !== child && !graph.hasEdge(parent, child));
    check(!syntax || incoming.get(child) === 0);
    graph.setEdge(parent, child, {});
    incoming.set(child, incoming.get(child) + 1);
    children.get(parent).push(child);
  });
  // Check every component for cycles before layout, including disconnected ones.
  var ready = graph.nodes().filter(function (id) { return !incoming.get(id); });
  check(!syntax || ready.length === 1);
  for (var i = 0; i < ready.length; i++) {
    children.get(ready[i]).forEach(function (child) {
      incoming.set(child, incoming.get(child) - 1);
      if (!incoming.get(child)) ready.push(child);
    });
  }
  check(ready.length === ids.size);
  if (syntax) orderedLayout(graph, children, ready[0]);
  return { graph: graph, title: spec.title };
}

// Accept only directed chains and standalone IDs. Layout uses internal IDs.
function parse(source, ctx) {
  var match = /^\s*digraph\s*(?:([a-z_]\w*)\s*)?\{([^{}]*)\}\s*$/i.exec(source);
  if (!match) throw new Error('Expected a directed graph');
  var graph = createGraph();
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
      setLabel(graph, id, ctx, label);
    }
    if (edge) graph.setEdge(prev, ids.get(label), {});
    prev = ids.get(label);
    edge = false;
    if (ids.size > 100 || graph.edgeCount() > 150) throw new Error('Graph too large');
  }
  if (!ids.size || edge) throw new Error('Incomplete graph');
  return { graph: graph, title: match[1] || 'Dependencies' };
}

export async function render(root, source, signal, id) {
  var canvas = document.createElement('canvas');
  var ctx = canvas.getContext('2d');
  var font = '13px system-ui';
  ctx.font = font;
  var data = (id === 'clay-tree' || !id && /^\s*\{/.test(source)) ? tree(JSON.parse(source), ctx) : parse(source, ctx);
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
  var nodeNumbers = new Map();
  var descriptions = graph.nodes().map(function (id, index) {
    nodeNumbers.set(id, index + 1);
    return (index + 1) + ': ' + graph.node(id).label;
  });
  var relationships = graph.edges().map(function (edge) {
    return nodeNumbers.get(edge.v) + ' to ' + nodeNumbers.get(edge.w);
  });
  canvas.setAttribute('aria-label', data.title);
  canvas.setAttribute('aria-description', 'Nodes: ' + descriptions.join('; ') +
    '. Directed connections: ' + (relationships.join('; ') || 'none') + '.');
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
