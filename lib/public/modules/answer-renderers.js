import { store } from './store.js';
import { renderA2uiBlocks } from './a2ui-chat.js';
import { renderWireframeBlocks } from './wireframe-chat.js';

// Only application code can register a renderer. Never construct imports from a fence.
var renderers = [
  { languages: ["smiles"], filename: "structure.smi", load: function () { return import("./answer-smiles.js"); } },
  { languages: ["abc", "abc-notation"], filename: "score.abc", load: function () { return import("./answer-abc.js"); } },
  { languages: ["clay-3d"], filename: "scene.json", load: function () { return import("./answer-three.js"); } },
  { languages: ["geojson"], filename: "map.geojson", load: function () { return import("./answer-geojson.js"); } },
  { languages: ["ansi", "ascii-art", "ascii"], filename: "art.txt", load: function () { return import("./answer-ansi.js"); } },
  { languages: ["dot", "graphviz"], filename: "dependencies.dot", load: function () { return import("./answer-graphviz.js"); } },
  { languages: ["clay-timeline"], filename: "timeline.json", load: function () { return import("./answer-timeline.js"); } },
  { languages: ["clay-svg"], filename: "drawing.svg", load: function () { return import("./answer-svg.js"); } },
  { languages: ["clay-grid"], filename: "table.json", load: function () { return import("./answer-grid.js"); } },
  { languages: ["vega-lite"], filename: "chart.vl.json", load: function () { return import("./answer-chart.js"); } },
  { languages: ['clay-a2ui'], render: renderA2uiBlocks },
  { languages: ['clay-sketch', 'plantuml', 'puml', 'salt'], render: renderWireframeBlocks },
  { languages: ['mermaid'], render: function (root, diagrams) { diagrams(root); } },
];

var languages = new Map();
renderers.forEach(function (entry) {
  entry.languages.forEach(function (name) {
    if (languages.has(name)) throw new Error('Duplicate answer renderer');
    languages.set(name, entry);
  });
});

function renderer(code) {
  for (var name of code.classList) {
    if (name.startsWith('language-') && languages.has(name.slice(9))) return languages.get(name.slice(9));
  }
}

export function isRenderedCode(code) {
  return !!renderer(code);
}

export function renderAnswerBlocks(root, diagrams) {
  if (store.get('replayingHistory')) return;
  var groups = new Map();
  root.querySelectorAll('pre > code[class*="language-"]').forEach(function (code) {
    var entry = renderer(code);
    if (!entry) return;
    if (!groups.has(entry)) groups.set(entry, []);
    groups.get(entry).push(code);
  });
  groups.forEach(function (codes, entry) {
    if (entry.render) entry.render(root, diagrams);
    else codes.forEach(function (code) { mount(code, entry); });
  });
}

function context() {
  return [store.get('myUserId'), store.get('currentSlug'), store.get('sessionOriginId'),
    store.get('projectSplitViewSocketGeneration'), store.get('panePendingBinding') || store.get('paneCommittedBinding')];
}

async function mount(code, entry) {
  var pre = code.parentElement;
  var row = pre.closest('.msg-assistant');
  if (!row || pre.dataset.answer || pre.closest('.msg-user, .tool-block, .tool-result, .tool-result-block, .tool-item, blockquote')) return;
  if (row.querySelectorAll('pre[data-answer]').length >= 6) return;
  pre.dataset.answer = 'loading';
  var source = code.textContent;
  var identity = context();
  try {
    var api = await import('./answer-view.js');
    var view = await api.buildAnswerView(entry, source, true);
    if (!pre.isConnected || code.textContent !== source || pre.closest('.msg-assistant') !== row ||
        context().some(function (value, i) { return value !== identity[i]; })) {
      delete pre.dataset.answer;
      return;
    }
    var details = document.createElement('details');
    details.appendChild(api.node('summary', 'Response source'));
    pre.dataset.answer = 'done';
    pre.replaceWith(view);
    details.appendChild(pre);
    view.appendChild(details);
  } catch (error) {
    pre.dataset.answer = 'unavailable';
    var status = document.createElement('p');
    status.textContent = 'Preview unavailable. Showing the original source.';
    pre.before(status);
  }
}

// The isolated surface can only select one of the answer's original data sets.
export async function boundView(view, index) {
  if (!['vega-lite', 'clay-grid'].includes(view.language) || !Number.isInteger(index) ||
      index < 0 || index >= view.cases.length) throw new Error('Unknown selection');
  var api = await import('./answer-view.js');
  return api.buildAnswerView(languages.get(view.language), JSON.stringify(view.cases[index].spec), true);
}
