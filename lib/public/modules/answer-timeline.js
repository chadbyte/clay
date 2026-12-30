import { calendarDate as date } from './answer-registry/fields.js';
import { selectable, uniqueSelectionLabels } from './answer-selection.js';
import { node } from './answer-view.js';

export function render(root, source) {
  var spec = JSON.parse(source);
  if (typeof spec.title !== 'string' || !spec.title.trim() || !Array.isArray(spec.events) ||
      !spec.events.length || spec.events.length > 100) throw new Error('Invalid timeline');
  var first = Infinity, last = -Infinity;
  var items = spec.events.map(function (event, index) {
    var start = date(event.start);
    var end = event.end === undefined ? start : date(event.end);
    if (end < start || typeof event.label !== 'string' || !event.label.trim()) throw new Error('Invalid event');
    first = Math.min(first, start);
    last = Math.max(last, end);
    return { index: index, start: start, end: end, event: event };
  });
  var selectionLabels = uniqueSelectionLabels(root, items, function (item) {
    return item.event.label + ' ' + item.event.start;
  }, 'event');
  var list = node('ol');
  list.className = 'answer-timeline';
  var ordered = items.slice().sort(function (a, b) { return a.start - b.start; });
  var filters = node('fieldset');
  var legend = node('legend', 'Filter timeline dates');
  var fromLabel = node('label', 'Start date '), from = node('input');
  var toLabel = node('label', 'End date '), to = node('input');
  from.type = to.type = 'date';
  from.setAttribute('aria-label', 'Start date'); to.setAttribute('aria-label', 'End date');
  from.value = new Date(first).toISOString().slice(0, 10);
  to.value = new Date(last).toISOString().slice(0, 10);
  fromLabel.appendChild(from); toLabel.appendChild(to);
  var reset = node('button', 'Reset date filter'); reset.type = 'button';
  var status = node('p'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  filters.append(legend, fromLabel, toLabel, reset);
  function renderItems() {
    var start = -Infinity, end = Infinity;
    try { if (from.value) start = date(from.value); if (to.value) end = date(to.value); }
    catch (error) { list.replaceChildren(); status.textContent = 'Enter dates using the four-digit year format.'; return; }
    list.replaceChildren();
    if (start > end) { status.textContent = 'Start date must be on or before end date.'; return; }
    var shown = 0;
    ordered.forEach(function (item) {
      if (item.end < start || item.start > end) return;
      var row = node('li');
      var event = item.event;
      var track = node('div');
      var bar = node('span');
      var scale = 100 / (last - first || 1);
      bar.style.left = (item.start - first) * scale + '%';
      bar.style.width = (item.end - item.start) * scale + '%';
      track.appendChild(bar);
      row.append(node('strong', event.label), node('small', event.start + (event.end ? ' – ' + event.end : '')), track);
      if (root.selectItem) {
        var choice = node('button', 'Select');
        choice.type = 'button';
        selectable(root, choice, item.index, selectionLabels[item.index]);
        row.appendChild(choice);
      }
      list.appendChild(row);
      shown++;
    });
    status.textContent = shown ? shown + (shown === 1 ? ' event shown.' : ' events shown.') : 'No events match this date range.';
  }
  from.addEventListener('input', renderItems);
  to.addEventListener('input', renderItems);
  reset.addEventListener('click', function () { from.value = new Date(first).toISOString().slice(0, 10); to.value = new Date(last).toISOString().slice(0, 10); renderItems(); });
  root.append(filters, status, list);
  renderItems();
  return spec.title;
}
