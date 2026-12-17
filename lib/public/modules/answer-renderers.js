import { store } from './store.js';
import { renderA2uiBlocks } from './a2ui-chat.js';
import { renderWireframeBlocks } from './wireframe-chat.js';

// Only application code can register a renderer. Never construct imports from a fence.
var renderers = [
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
  });
}
