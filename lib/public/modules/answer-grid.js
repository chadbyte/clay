import { selectable, uniqueSelectionLabels } from './answer-selection.js';
import { node, button, download } from './answer-view.js';

// Compare decimal magnitudes without rounding significant digits or expanding exponents.
function numericKey(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  var match = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(String(value).trim());
  if (!match || (!match[2] && !match[3])) return null;
  var fraction = match[3] || '';
  var digits = (match[2] + fraction).replace(/^0+/, '');
  if (!digits) return { sign: 0 };
  var magnitude = BigInt(digits.length - fraction.length) + BigInt(match[4] || '0');
  var end = digits.length;
  while (digits[end - 1] === '0') end--;
  return { sign: match[1] === '-' ? -1 : 1, magnitude: magnitude, digits: digits.slice(0, end) };
}

function compareNumeric(left, right) {
  if (left.sign !== right.sign) return left.sign - right.sign;
  if (!left.sign) return 0;
  if (left.magnitude !== right.magnitude) return left.magnitude < right.magnitude ? -left.sign : left.sign;
  if (left.digits === right.digits) return 0;
  return left.digits < right.digits ? -left.sign : left.sign;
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
  var controlNames = columns.map(function (name) { return name.replace(/\s+/g, ' ').trim(); });
  var reservedNames = new Set(controlNames);
  if (reservedNames.size !== controlNames.length || controlNames.some(function (name) {
    return reservedNames.has(name + ' ↑') || reservedNames.has(name + ' ↓');
  })) {
    controlNames = controlNames.map(function (name, index) { return 'Column ' + (index + 1) + ': ' + name; });
  }
  var selectionLabels = uniqueSelectionLabels(root, rows, function (row) {
    return row[0];
  }, 'row', function (row) {
    return row.slice(1).map(function (value) { return String(value); }).join(', ');
  });
  // Reserve transient toolbar labels and expanded-view actions as well.
  var actions = new Set(['Reset', 'Retry reset', 'Expand', 'Open in workbench', 'Close', 'Full screen',
    'More actions', 'Copy source', 'Copied', 'Copy failed', 'Download source', 'Previous', 'Next', 'Download CSV']);
  // Reserve choices in original row order, even when filtered off the page.
  selectionLabels.forEach(function (label) { actions.add(('Select ' + label).trim()); });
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
    label.append(checkbox, controlNames[index]); fields.appendChild(label);
    checkbox.onchange = function () {
      if (!visible.some(function (shown, i) { return i !== index && shown; })) checkbox.checked = true;
      visible[index] = checkbox.checked;
      if (!checkbox.checked && order === index) order = -1;
      page = 0; draw();
    };
    var th = node('th');
    th.scope = 'col';
    th.appendChild(button(controlNames[index], function () {
      direction = order === index ? -direction : 1;
      order = index; page = 0; draw();
    }));
    var heading = controlNames[index];
    if (actions.has(heading) || actions.has(heading + ' ↑') || actions.has(heading + ' ↓')) {
      var sortName = 'Sort by ' + controlNames[index];
      while (reservedNames.has(sortName)) sortName += ' (column ' + (index + 1) + ')';
      th.firstChild.setAttribute('aria-label', sortName);
    }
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
  var expanded = new Set();
  var disclosures = new Map();
  function draw() {
    var needle = search.value.toLowerCase();
    filtered = rows.filter(function (row) {
      return !needle || row.some(function (cell, i) { return visible[i] && String(cell ?? '').toLowerCase().includes(needle); });
    });
    if (order >= 0) {
      var keys = new Map();
      filtered.forEach(function (row) { keys.set(row, numericKey(row[order])); });
      filtered.sort(function (a, b) {
        var left = keys.get(a), right = keys.get(b);
        if (left && right) return direction * compareNumeric(left, right);
        if (left || right) return left ? -direction : direction;
        return direction * collator.compare(String(a[order] ?? ''), String(b[order] ?? ''));
      });
    }
    Array.from(labels.children).forEach(function (th, i) {
      if (i === columns.length) return;
      th.hidden = !visible[i];
      th.setAttribute('aria-sort', order !== i ? 'none' : direction > 0 ? 'ascending' : 'descending');
      th.firstChild.textContent = controlNames[i] + (order !== i ? '' : direction > 0 ? ' ↑' : ' ↓');
    });
    page = Math.min(page, Math.max(0, Math.ceil(filtered.length / size) - 1));
    var start = page * size;
    // Snapshot before replacing rows. The toggle event can still be queued
    // when another control redraws the table. Keep only keys for hidden cells.
    disclosures.forEach(function (key, details) {
      if (details.open) expanded.add(key);
      else expanded.delete(key);
    });
    disclosures.clear();
    body.replaceChildren();
    filtered.slice(start, start + size).forEach(function (row) {
      var originalIndex = rows.indexOf(row);
      var tr = node('tr');
      if (root.selectItem) {
        var choose = node('button', 'Select');
        choose.type = 'button';
        selectable(root, choose, originalIndex, selectionLabels[originalIndex]);
        var action = node('td');
        action.appendChild(choose);
      }
      row.forEach(function (cell, column) {
        if (!visible[column]) return;
        var td = node('td', cell ?? '');
        if (typeof cell === 'number' && cell < 0) td.style.color = 'var(--error)';
        if (typeof cell === 'string' && cell.length > 100) {
          var details = node('details');
          var key = originalIndex * columns.length + column;
          disclosures.set(details, key);
          details.open = expanded.has(key);
          var summary = node('summary', cell.slice(0, 80) + '…');
          summary.setAttribute('aria-label', 'Source row ' + (originalIndex + 1) + ', ' + controlNames[column] + ': ' + summary.textContent);
          details.append(summary, node('div', cell));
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
  if (root.boundParameters) {
    root.updateBoundParameters = function (next) {
      rows = next.rows;
      draw();
    };
  }
  draw();
  return doc.title;
}
