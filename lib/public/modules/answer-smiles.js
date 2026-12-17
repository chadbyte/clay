import { languages } from './answer-registry/catalog.js';
import { Drawer, Parser } from '../vendor/answer-smiles.js';

// The parser accepts unmatched ring labels. A closed label may be reused later.
function validateRings(data) {
  var open = new Map();
  function visit(atom, parent) {
    var connected = new Set([atom, parent]);
    atom.ringbonds.forEach(function (ring) {
      if (!open.has(ring.id)) {
        open.set(ring.id, atom);
        return;
      }
      var start = open.get(ring.id);
      if (connected.has(start)) throw new Error('Invalid ring bond');
      connected.add(start);
      open.delete(ring.id);
    });
    atom.branches.forEach(function (branch) { visit(branch, atom); });
    if (atom.next) visit(atom.next, atom);
  }
  visit(data, null);
  if (open.size) throw new Error('Unclosed ring');
}

export function render(root, source) {
  var limits = languages.get('smiles').constraints;
  var text = source.trim();
  if (text.length > limits.characters || !/^[A-Za-z0-9@+\-#=()[\]/\\%]+$/.test(text) ||
      (text.match(/[A-Zbcnops]/g) || []).length > limits.atoms || (text.match(/\d/g) || []).length > limits.digits) {
    throw new Error('Unsupported structure');
  }
  var data = Parser.parse(text);
  validateRings(data);
  var drawer = new Drawer({ width: 440, height: 240 });
  var svg = drawer.draw(data, null, 'light');
  if (!svg.querySelector('line, path, text') || /NaN|Infinity/.test(svg.outerHTML)) throw new Error('Invalid drawing');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Molecular structure ' + text);
  svg.style.cssText = 'display:block;width:100%;max-width:440px;height:240px;margin:auto;background:#fff;border-radius:8px';
  // Scope the generated gradients and masks to this drawing.
  var host = document.createElement('div');
  host.dataset.previewShadow = '';
  host.attachShadow({ mode: 'open' }).appendChild(svg);
  root.appendChild(host);
  return 'Molecular structure';
}
