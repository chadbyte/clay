import { node } from './answer-view.js';

export async function render(root, source) {
  if (typeof source !== 'string' || source.length > 100000) throw new Error('Invalid academic source');
  var spec = JSON.parse(source);
  switch (spec.kind) {
    case 'math':
    case 'geometry':
      return (await import('./academic-maths.js')).render(root, spec);
    case 'citation':
    case 'text':
      return (await import('./academic-reading.js')).render(root, spec);
    case 'structure':
      return (await import('./academic-structure.js')).render(root, spec);
    case 'sequence':
      return sequence(root, spec);
    case 'reaction':
      return reaction(root, spec);
    default:
      throw new Error('Unknown academic format');
  }
}

function sequence(root, spec) {
  if (!Array.isArray(spec.rows) || !spec.rows.length || spec.rows.length > 24) throw new Error('Invalid rows');
  if (typeof spec.rows[0].sequence !== 'string') throw new Error('Invalid sequence');
  var width = spec.rows[0].sequence.length;
  if (!width || width > 3000) throw Error('Invalid alignment width');
  var matches = Array(width).fill('|');
  var lines = spec.rows.map(function (row) {
    if (typeof row.name !== 'string' || !row.name.trim() || row.name.length > 24 || /[\r\n]/.test(row.name) ||
        typeof row.sequence !== 'string' || row.sequence.length !== width ||
        !/^[A-Z*-]+$/.test(row.sequence)) throw new Error('Invalid aligned sequence');
    for (var i = 0; i < width; i++) {
      if (row.sequence[i] === '-' || row.sequence[i] !== spec.rows[0].sequence[i]) matches[i] = ' ';
    }
    return [row.name,row.sequence];
  });
  if (lines.length > 1) lines.push(['Identical columns',matches.join('')]);
  var pre = node('pre');
  pre.style.display='grid';
  pre.style.gridTemplateColumns='max-content max-content';
  pre.style.columnGap='1ch';
  lines.forEach(function (line) {
    pre.appendChild(node('span',line[0]));
    var sequence=node('span',line[1]);
    sequence.dataset.sequence='true';
    pre.appendChild(sequence);
  });
  pre.style.whiteSpace = 'pre';
  pre.style.overflowX = 'auto';
  pre.tabIndex = 0;
  pre.setAttribute('role', 'region');
  pre.setAttribute('aria-label', 'Sequence alignment, ' + width + ' columns. Use left and right arrows to scroll.');
  pre.addEventListener('keydown', function (event) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || pre.scrollWidth <= pre.clientWidth) return;
    var step = Math.max(40, Math.floor(pre.clientWidth / 4));
    if (event.key === 'ArrowLeft') pre.scrollLeft -= step;
    else if (event.key === 'ArrowRight') pre.scrollLeft += step;
    else if (event.key === 'Home') pre.scrollLeft = 0;
    else if (event.key === 'End') pre.scrollLeft = pre.scrollWidth;
    else return;
    event.preventDefault();
  });
  root.appendChild(pre);
  return 'Sequence alignment · ' + width + ' columns';
}

async function reaction(root, spec) {
  var row = node('div');
  row.style.cssText = 'display:flex;align-items:center;flex-wrap:wrap;gap:8px';
  var smiles;
  for (var side of [spec.reactants, spec.products]) {
    if (!Array.isArray(side) || !side.length || side.length > 5) throw new Error('Invalid side');
    if (side === spec.products) {
      var arrow = node('span', spec.reversible === true ? '⇌' : '→');
      if (spec.conditions !== undefined) {
        if (typeof spec.conditions !== 'string' || spec.conditions.length > 80) throw new Error('Invalid conditions');
        arrow.prepend(node('small', spec.conditions), node('br'));
      }
      row.appendChild(arrow);
    }
    for (var i = 0; i < side.length; i++) {
      var part = side[i];
      if (i) row.appendChild(node('span', '+'));
      if (typeof part.formula !== 'string' || !/^[A-Za-z0-9()·.]{1,80}$/.test(part.formula)) throw new Error('Invalid formula');
      var cell = node('span');
      var formula = part.formula.replace(/^\d+/, function (coefficient) {
        cell.appendChild(node('span', coefficient));
        return '';
      });
      if (part.isotope !== undefined) {
        if (!Number.isInteger(part.isotope) || part.isotope < 1 || part.isotope > 999) throw new Error('Invalid isotope');
        cell.appendChild(node('sup', part.isotope));
      }
      formula.split(/(\d+)/).forEach(function (piece, index, pieces) {
        var subscript = index % 2 && !/[·.]$/.test(pieces[index - 1]);
        if (piece) cell.appendChild(node(subscript ? 'sub' : 'span', piece));
      });
      if (part.charge !== undefined) {
        if (typeof part.charge !== 'string' || !/^\d?[+-]$/.test(part.charge)) throw new Error('Invalid charge');
        cell.appendChild(node('sup', part.charge));
      }
      if (part.smiles !== undefined) {
        smiles = smiles || await import('./answer-smiles.js');
        var drawing = node('div');
        drawing.style.width = '150px';
        smiles.render(drawing, part.smiles);
        cell.appendChild(drawing);
      }
      row.appendChild(cell);
    }
  }
  root.appendChild(row);
  return 'Chemical equation';
}
