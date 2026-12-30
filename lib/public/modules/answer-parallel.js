import { selectable } from './answer-selection.js';
import { node } from './answer-view.js';

function passage(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 4000) throw Error('Invalid passage');
  var p = node('p', text);
  p.dir = 'auto';
  return p;
}

export function render(root, source) {
  var spec = JSON.parse(source);
  if (typeof spec.title !== 'string' || !spec.title.trim() || spec.title.length > 120 ||
      !Array.isArray(spec.rows) || !spec.rows.length || spec.rows.length > 100) throw Error('Invalid comparison');
  var list = node('ol');
  list.className = 'answer-parallel';
  spec.rows.forEach(function (pair, index) {
    if (!Array.isArray(pair) || pair.length !== 2) throw Error('Expected paired passages');
    var row = node('li');
    row.append(passage(pair[0]), passage(pair[1]));
    if (root.selectItem) {
      var choice = node('button', 'Select');
      choice.type = 'button';
      selectable(root, choice, index, 'passage ' + (index + 1));
      row.appendChild(choice);
    }
    list.appendChild(row);
  });
  root.append(list);
  return spec.title;
}
