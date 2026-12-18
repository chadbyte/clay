import { selectable } from './answer-selection.js';
import { inspectJson } from './answer-json-source.js';
import { check, node, button, plot, number, range } from './specialised-controls.js';
import { audioCharacters, hostLimits } from './answer-registry/catalog.js';
import { runCalculation } from './answer-calculation.js';

export async function render(content, source) {
  check(source.length <= audioCharacters);
  var data = JSON.parse(source);
  check(data.kind === 'audio' || source.length <= hostLimits.characters);
  content.classList.add('specialised-view');
  switch (data.kind) {
    case 'diff': return diff(content, data);
    case 'json':
      return tree(content, inspectJson(source,data,{number:function (text) { return new NumericToken(text); }}));
    case 'candles': return candles(content, data);
    case 'pgn': case 'sgf':
      return (await import('./specialised-board.js')).board(content, data);
    case 'midi': case 'tab': case 'musicxml': case 'audio':
      return (await import('./specialised-music.js')).music(content, data);
    default: throw new Error('Unknown specialised view');
  }
}

async function diff(root, data) {
  check(typeof data.before === 'string' && typeof data.after === 'string');
  var blocks = await runCalculation('diff',data,root.previewController && root.previewController.signal);
  var split = false, folded = true, body = node('div');
  function show() {
    body.replaceChildren();
    blocks.forEach(function (group) {
      var row = node('div');
      if (group.same && folded && group.old.length > 2) {
        var details = node('details');
        details.append(node('summary', group.old.length + ' unchanged lines'), row);
        body.append(details);
      } else body.append(row);
      if (split) { row.style.display = 'grid'; row.style.gridTemplateColumns = '1fr 1fr'; }
      function lines(values, marker) {
        var el = node('div', values.map(function (line) { return (group.same ? '  ' : marker) + line; }).join('\n'));
        el.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.6 monospace';
        if (!group.same) el.style.backgroundColor = marker === '- ' ? '#d7454520' : '#1baf7520';
        row.append(el);
      }
      lines(group.old, '- ');
      if (!group.same || split) lines(group.next, '+ ');
    });
  }
  var layout = button('Side by side', function () {
    split = !split; layout.textContent = split ? 'Inline' : 'Side by side'; show();
  });
  var fold = button('Show unchanged', function () {
    folded = !folded; fold.textContent = folded ? 'Show unchanged' : 'Fold unchanged'; show();
  });
  root.append(layout, fold, body);
  show();
  return 'Changes';
}

// The envelope has already passed JSON.parse. Tag numeric tokens separately
// from strings so copying a subtree never rounds identifiers or decimals.
class NumericToken {
  constructor(text) { this.text = text; }
}

function serialise(value) {
  if (value instanceof NumericToken) return value.text;
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(serialise).join(',') + ']';
  return '{' + Object.keys(value).map(function (key) {
    return JSON.stringify(key) + ':' + serialise(value[key]);
  }).join(',') + '}';
}

function tree(root, data) {
  check(Object.hasOwn(data, 'value'));
  var count = 0;
  function inspect(value, depth) {
    check(++count <= 1000 && depth <= 16);
    if (value && typeof value === 'object' && !(value instanceof NumericToken)) Object.values(value).forEach(function (v) { inspect(v, depth + 1); });
    else check(typeof value !== 'number' || Number.isFinite(value));
  }
  inspect(data.value, 0);
  var search = node('input'), status = node('output'), body = node('div');
  search.type = 'search';
  search.placeholder = 'Find key or value';
  search.setAttribute('aria-label', search.placeholder);
  function branch(value, key, path, query) {
    var obj = value && typeof value === 'object' && !(value instanceof NumericToken);
    var label = key + (obj ? ' (' + Object.keys(value).length + ')' : ': ' + serialise(value));
    var hit = key.toLowerCase().includes(query) || (!obj && serialise(value).toLowerCase().includes(query));
    var el = node(obj ? 'details' : 'div');
    el.style.paddingLeft = '10px';
    el.style.overflowWrap = 'anywhere';
    var title = node(obj ? 'summary' : 'span', label + ' ');
    function copy(name, read) {
      title.append(button(name, async function () {
        try { await navigator.clipboard.writeText(read()); status.textContent = 'Copied'; }
        catch (error) { status.textContent = 'Copy unavailable'; }
      }));
    }
    copy('Path', function () { return path; });
    copy('Value', function () { return serialise(value); });
    el.append(title);
    if (obj) {
      el.open = !!query || path === '$';
      var entries = Object.entries(value);
      var cursor = 0;
      function more() {
        var added = 0;
        while (cursor < entries.length && added < 50) {
          var pair = entries[cursor++];
          var next = path + '[' + (Array.isArray(value) ? pair[0] : JSON.stringify(pair[0])) + ']';
          var child = branch(pair[1], pair[0], next, hit ? '' : query);
          if (child) { el.append(child); added++; }
        }
        if (cursor < entries.length) {
          var load = button('Show more', function () {
            load.remove();
            more();
          });
          el.append(load);
        }
      }
      if (query || el.open) more();
      else el.addEventListener('toggle', function () { if (el.open && !cursor) more(); });
    }
    return hit || el.childElementCount > 1 ? el : null;
  }
  search.oninput = function () {
    body.replaceChildren(branch(data.value, '$', '$', search.value.toLowerCase()) || node('p', 'No matches'));
  };
  root.append(search, status, body);
  search.oninput();
  return 'JSON explorer';
}

function candles(root, data) {
  var rows = data.rows;
  check(Array.isArray(rows) && rows.length && rows.length <= 500);
  rows.forEach(function (r) {
    check(Array.isArray(r) && r.length === 6 && typeof r[0] === 'string' && r[0].length <= 60);
    r.slice(1).forEach(function (v) { number(v, -1e12, 1e12); });
    check(r[2] >= Math.max(r[1],r[4]) && r[3] <= Math.min(r[1],r[4]) && r[5] >= 0);
  });
  var ctx = plot(root, 'Candles, moving average and volume', 720, 290);
  var size = Math.min(40, rows.length), pos = rows.length - 1;
  var start = rows.length - size;
  var average = data.period ?? Math.min(5, size);
  check(Number.isInteger(average) && average > 0 && average <= rows.length);
  var info = node('output');
  function paint() {
    ctx.clearRect(0,0,720,290);
    start = Math.max(0, Math.min(rows.length-size, Math.max(pos-size+1, Math.min(start,pos))));
    first.value = start+1;
    last.value = start+size;
    zoom.value = rows.length-size;
    cursor.value = pos;
    visible.textContent = rows[start][0] + ' – ' + rows[start+size-1][0];
    var slice = rows.slice(start, start + size);
    var bounds = slice;
    var high = Math.max.apply(null, bounds.map(function (r) { return r[2]; }));
    var low = Math.min.apply(null, bounds.map(function (r) { return r[3]; }));
    var volume = Math.max.apply(null, slice.map(function (r) { return r[5]; })) || 1;
    function movingAverage(end) {
      return rows.slice(end-average,end).reduce(function (sum, v) { return sum + v[4]; }, 0)/average;
    }
    for (var k = Math.max(average, start+1); k <= start+size; k++) {
      var meanValue = movingAverage(k);
      high = Math.max(high,meanValue);
      low = Math.min(low,meanValue);
    }
    ctx.fillStyle = '#7089ec25';
    ctx.fillRect((pos-start)*720/size,0,720/size,290);
    function y(v) { return 10 + (high-v)/(high-low || 1)*210; }
    var w = 720/size, line = new Path2D();
    slice.forEach(function (r, i) {
      var x = w*(i+0.5);
      ctx.fillStyle = r[4] >= r[1] ? '#159d77' : '#db6052';
      ctx.fillRect(x-1,y(r[2]),2,y(r[3])-y(r[2]));
      ctx.fillRect(x-w*.32,Math.min(y(r[1]),y(r[4])),w*.64,Math.max(1, Math.abs(y(r[1])-y(r[4]))));
      ctx.fillRect(x-w*.32,290,w*.64,-50*r[5]/volume);
      var end = start+i+1;
      if (end >= average) {
        var mean = movingAverage(end);
        line.lineTo(x,y(mean));
      }
    });
    ctx.strokeStyle = '#7089ec'; ctx.lineWidth = 2; ctx.stroke(line);
    info.textContent = rows[pos][0] + ' · OHLC ' + rows[pos].slice(1,5).join(' / ') + ' · Volume ' + rows[pos][5] + ' · MA ' + average + ' = ' +
      (pos+1 >= average ? Number(movingAverage(pos+1).toPrecision(10)) : 'Insufficient history');
  }
  function selectPeriod(event) {
    if (root.selectItem && event.isTrusted && root.isConnected && !root.previewController?.signal.aborted) {
      root.selectItem(pos);
    }
  }
  var cursor = range('Period',rows.length-1,pos,function (i) { pos=i; paint(); });
  if (root.selectItem) {
    cursor.addEventListener('input', selectPeriod);
    root.syncSelection = function (index) {
      if (Number.isInteger(index) && index >= 0 && index < rows.length) {
        pos = index;
        paint();
      }
    };
  }
  var zoom = range('Zoom',rows.length-1,rows.length-size,function (i) { size=rows.length-i; paint(); });
  var visible = node('small');
  function endpoint(label) {
    var input = node('input');
    input.type = 'number';
    input.min = 1;
    input.max = rows.length;
    input.setAttribute('aria-label',label);
    input.onchange = function (event) {
      if (input.validity.valid && input.value) {
        var a = first.valueAsNumber, b = last.valueAsNumber;
        if (a > b) {
          if (input === first) b = a;
          else a = b;
        }
        start = a-1;
        size = b-a+1;
        pos = Math.max(start,Math.min(pos,b-1));
        selectPeriod(event);
      }
      paint();
    };
    return input;
  }
  var first = endpoint('First row'), last = endpoint('Last row');
  ctx.canvas.addEventListener('click',function (event) {
    var rect = ctx.canvas.getBoundingClientRect();
    if (!rect.width) return;
    pos = start + Math.min(size-1,Math.max(0,Math.floor((event.clientX-rect.left)*size/rect.width)));
    paint();
    selectPeriod(event);
  });
  root.append('Period ',cursor,' Zoom ',zoom,node('br'),'Rows ',first,' to ',last,visible,info);
  if (root.selectItem) rows.forEach(function (row, index) {
    var choice = node('button', row[0] || String(index + 1));
    choice.type = 'button';
    selectable(root, choice, index, 'row ' + (index + 1) + ' ' + row[0]);
    root.appendChild(choice);
  });
  paint();
  return 'Price and volume';
}
