import { selectable } from './answer-selection.js';
import { node, button, download } from './answer-view.js';

function numericValue(value) {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string' || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) return null;
  var number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function csvCell(value) {
  var text = String(value ?? '');
  if (typeof value === 'string' && /^[\s\u0000-\u001f]*[=+@\-＝＋＠－]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export function render(root, source) {
  var doc = JSON.parse(source), columns = doc.columns, rows = doc.rows;
  if (typeof doc.title !== 'string' || !doc.title.trim() || doc.title.length > 120 ||
      !Array.isArray(columns) || !columns.length || columns.length > 24 ||
      columns.some(function (name) { return typeof name !== 'string' || !name.trim() || name.length > 80; }) ||
      new Set(columns).size !== columns.length || !Array.isArray(rows) || rows.length > 1000 ||
      rows.some(function (row) {
        return !Array.isArray(row) || row.length !== columns.length || row.some(function (cell) {
          return cell !== null && !Number.isFinite(cell) && typeof cell !== 'string' && typeof cell !== 'boolean';
        });
      })) throw new Error('Invalid table');
  var search = node('input'), count = node('span'), table = node('table'), body = node('tbody');
  search.type = 'search'; search.placeholder = 'Filter rows'; search.setAttribute('aria-label', 'Filter rows');
  count.setAttribute('role', 'status');
  table.setAttribute('aria-label', doc.title);
  var order = -1, direction = 1, page = 0, filtered = rows, size = 20;
  var fields = node('details'), labels = node('tr'), head = node('thead');
  fields.appendChild(node('summary', 'Columns'));
  var visible = columns.map(function (name, index) {
    var label = node('label'), checkbox = node('input');
    checkbox.type = 'checkbox'; checkbox.checked = true;
    label.append(checkbox, name); fields.appendChild(label);
    checkbox.onchange = function () {
      if (!visible.some(function (shown, i) { return i !== index && shown; })) checkbox.checked = true;
      visible[index] = checkbox.checked;
      if (!checkbox.checked && order === index) order = -1;
      page = 0; draw();
    };
    var th = node('th');
    th.scope = 'col';
    th.appendChild(button(name, function () {
      direction = order === index ? -direction : 1;
      order = index; page = 0; draw();
    }));
    labels.appendChild(th);
    return true;
  });
  if (root.selectItem) labels.appendChild(node('th', 'Choice'));
  head.appendChild(labels); table.append(head, body);
  var previous = button('Previous', function () { page--; draw(); });
  var next = button('Next', function () { page++; draw(); });
  var save = button('Download CSV', function () {
    var lines = [columns].concat(filtered).map(function (row) {
      return row.filter(shown).map(csvCell).join(',');
    });
    download(lines.join('\r\n'), 'table.csv', 'text/csv;charset=utf-8');
  });
  function shown(value, index) { return visible[index]; }
  var toolbar = node('div'), footer = node('div'), viewport = node('div');
  toolbar.className = footer.className = 'answer-actions';
  viewport.className = 'answer-table';
  toolbar.append(search, save);
  viewport.appendChild(table);
  footer.append(count, previous, next);
  root.append(toolbar, fields, viewport, footer);
  search.oninput = function () { page = 0; draw(); };
  var collator = new Intl.Collator(undefined, { numeric: true });
  function draw() {
    var needle = search.value.toLowerCase();
    filtered = rows.filter(function (row) {
      return !needle || row.some(function (cell, i) { return visible[i] && String(cell ?? '').toLowerCase().includes(needle); });
    });
    if (order >= 0) filtered.sort(function (a, b) {
      var x = a[order], y = b[order];
      var left = numericValue(x), right = numericValue(y);
      if (left !== null && right !== null) return direction * (left - right);
      if (left !== null || right !== null) return left !== null ? -direction : direction;
      return direction * collator.compare(String(x ?? ''), String(y ?? ''));
    });
    Array.from(labels.children).forEach(function (th, i) {
      if (i === columns.length) return;
      th.hidden = !visible[i];
      th.setAttribute('aria-sort', order !== i ? 'none' : direction > 0 ? 'ascending' : 'descending');
      th.firstChild.textContent = columns[i] + (order !== i ? '' : direction > 0 ? ' ↑' : ' ↓');
    });
    var start = page * size;
    body.replaceChildren();
    filtered.slice(start, start + size).forEach(function (row) {
      var tr = node('tr');
      if (root.selectItem) {
        var choose = node('button', 'Select');
        choose.type = 'button';
        selectable(root, choose, rows.indexOf(row), String(row[0]));
        var action = node('td');
        action.appendChild(choose);
      }
      row.filter(shown).forEach(function (cell) {
        var td = node('td', cell ?? '');
        if (typeof cell === 'number' && cell < 0) td.style.color = 'var(--error)';
        if (typeof cell === 'string' && cell.length > 100) {
          var details = node('details');
          details.append(node('summary', cell.slice(0, 80) + '…'), node('div', cell));
          td.replaceChildren(details);
        }
        tr.appendChild(td);
      });
      if (root.selectItem) tr.appendChild(action);
      body.appendChild(tr);
    });
    count.textContent = filtered.length ? (start + 1) + '–' + Math.min(start + size, filtered.length) + ' of ' + filtered.length : 'No matching rows';
    previous.disabled = !page; next.disabled = start + size >= filtered.length;
    previous.hidden = next.hidden = filtered.length <= size;
  }
  draw();
  return doc.title;
}
