import { node } from './answer-view.js';

function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      new Date(value).toISOString().slice(0, 10) !== value) throw new Error('Invalid date');
  return Date.parse(value);
}

export function render(root, source) {
  var spec = JSON.parse(source);
  if (typeof spec.title !== 'string' || !spec.title.trim() || !Array.isArray(spec.events) ||
      !spec.events.length || spec.events.length > 100) throw new Error('Invalid timeline');
  var first = Infinity, last = -Infinity;
  var items = spec.events.map(function (event) {
    var start = date(event.start);
    var end = event.end === undefined ? start : date(event.end);
    if (end < start || typeof event.label !== 'string' || !event.label.trim()) throw new Error('Invalid event');
    first = Math.min(first, start);
    last = Math.max(last, end);
    return { start: start, end: end, event: event };
  });
  var list = node('ol');
  list.className = 'answer-timeline';
  items.sort(function (a, b) { return a.start - b.start; }).forEach(function (item) {
    var row = node('li');
    var event = item.event;
    var track = node('div');
    var bar = node('span');
    var scale = 100 / (last - first || 1);
    bar.style.left = (item.start - first) * scale + '%';
    bar.style.width = (item.end - item.start) * scale + '%';
    track.appendChild(bar);
    row.append(node('strong', event.label), node('small', event.start + (event.end ? ' – ' + event.end : '')), track);
    list.appendChild(row);
  });
  root.appendChild(list);
  return spec.title;
}
