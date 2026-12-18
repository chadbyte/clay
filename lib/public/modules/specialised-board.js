import { check, node, button, range, plot } from './specialised-controls.js';

async function chess(data) {
  var Chess = (await import('../vendor/answer-chess.js')).Chess;
  check(data.fen === undefined || (typeof data.fen === 'string' && /^[prnbqkPRNBQK1-8/]+ [wb] [-KQkq]+ [-a-h36]+ \d{1,4} \d{1,4}$/.test(data.fen)));
  check(data.fen !== undefined || typeof data.pgn === 'string');
  var game = new Chess(data.fen);
  var source = data.pgn ?? '';
  check(typeof source === 'string' && source.length <= 6000);
  check(!/\[(?:FEN|SetUp)\s/i.test(source));
  var moves = source.replace(/\[\w+\s+"[^"\n]*"\]/g, '').replace(/\{[^{}]*\}/g, '')
    .replace(/\d+\.(?:\.\.)?/g, ' ').replace(/(?:1-0|0-1|1\/2-1\/2|\*)\s*$/, '').trim();
  var tokens = moves ? moves.split(/\s+/) : [];
  check(tokens.length <= 300);
  var repetitions = new Map([[game.fen().split(' ').slice(0,4).join(' '),1]]);
  var frames = [{label:'Start', cells:game.board().flat(), fen:game.fen(), repetitionDraw:false}];
  tokens.forEach(function (move) {
    check(/^[KQRBNOa-h1-8x+#=!?-]{1,12}$/.test(move));
    var played = game.move(move, {strict:true});
    var key = game.fen().split(' ').slice(0,4).join(' ');
    var count = (repetitions.get(key) || 0) + 1;
    repetitions.set(key,count);
    frames.push({label:played.san, cells:game.board().flat(), fen:game.fen(), repetitionDraw:count >= 3});
  });
  return {size:8, frames:frames, Chess:Chess};
}

function go(data) {
  var source = data.sgf;
  check(typeof source === 'string' && source.length < 8000);
  var match = /^\(;((?:[A-Z]+\[[^\[\]]*\])*)((?:;[BW]\[(?:[a-s]{2})?\])*)\)$/.exec(source.trim());
  check(match && /^(?:(?:GM\[1\]|FF\[4\]|CA\[UTF-8\]|SZ\[(?:9|13|19)\]))*$/.test(match[1]));
  check(match[1].indexOf('SZ[') === match[1].lastIndexOf('SZ['));
  var n = Number(match[1].match(/SZ\[(\d+)\]/)?.[1] || 19);
  var cells = Array(n*n).fill('');
  var captures = {B:0,W:0};
  var frames = [{label:'Start', cells:cells,captures:{B:0,W:0}}];
  function group(point) {
    var stones = new Set([point]);
    for (var p of stones) {
      for (var q of neighbours(p)) {
        if (!cells[q]) return [];
        if (cells[q] === cells[point]) stones.add(q);
      }
    }
    return Array.from(stones);
  }
  function neighbours(p) {
    var list = [];
    if (p >= n) list.push(p-n);
    if (p+n < n*n) list.push(p+n);
    if (p%n) list.push(p-1);
    if (p%n < n-1) list.push(p+1);
    return list;
  }
  match[2].split(';').slice(1).forEach(function (token) {
    check(frames.length <= 500);
    var side = token[0], xy = token.slice(2,-1);
    cells = cells.slice();
    if (xy) {
      var x = xy.charCodeAt(0)-97, y = xy.charCodeAt(1)-97, pos = y*n+x;
      check(x < n && y < n && !cells[pos]);
      cells[pos] = side;
      neighbours(pos).forEach(function (q) {
        if (cells[q] && cells[q] !== side) {
          var captured = group(q);
          if (captured.length) {
            captured.forEach(function (p) { cells[p] = ''; });
            captures[side] += captured.length;
          }
        }
      });
      check(!group(pos).length);
      if (frames.length > 1) check(cells.some(function (stone, at) { return stone !== frames[frames.length-2].cells[at]; }));
    }
    frames.push({cells:cells,label:token,captures:{B:captures.B,W:captures.W}});
  });
  return {size:n, frames:frames};
}

// A PGN branch replaces the preceding move. SGF children continue the
// current position. Limit expansion before allocating board snapshots.
function variations(record, isGo) {
  var raw = isGo ? record.sgf : record.pgn;
  if (raw === undefined && !isGo) return [record];
  check(typeof raw === 'string' && raw.length <= (isGo ? 7999 : 6000));
  var source = raw.trim();
  if (isGo) {
    check(source.startsWith('(') && source.endsWith(')'));
    source = source.slice(1, -1);
  } else {
    check(!/\[(?:FEN|SetUp)\s/i.test(source));
    source = source.replace(/\[\w+\s+"[^"\n]*"\]/g, ' ').replace(/\{[^{}]*\}/g, ' ')
      .replace(/\d+\.(?:\.\.)?/g, ' ').replace(/\$\d+/g, ' ');
  }
  var tokens = isGo ? source.match(/[()]|[^()]+/g) || [] : source.match(/[()]|[^()\s]+/g) || [];
  var index = 0, branches = 0;
  function read(prefix, nested) {
    var paths = [], child = false, count = 0;
    while (index < tokens.length && tokens[index] !== ')') {
      var token = tokens[index++];
      if (token === '(') {
        check(++branches <= 8 && count > 0);
        child = true;
        paths.push.apply(paths, read(isGo ? prefix.slice() : prefix.slice(0,-1), true));
      } else {
        if (isGo && !token.trim()) continue;
        check(!isGo || !child);
        prefix.push(token.trim());
        count++;
      }
    }
    if (nested) check(count && tokens[index++] === ')');
    if (!isGo || !child) paths.unshift(prefix);
    return paths;
  }
  var lines = read([], false);
  check(index === tokens.length && lines.length <= 5);
  return lines.map(function (line) {
    return isGo ? { sgf: '(' + line.join('') + ')' } : { pgn: line.join(' '), fen: record.fen };
  });
}

// Compress runs of forced moves. Every nested list represents one fork.
function variationTree(games, choose) {
  var tree = node('nav'), buttons = [];
  tree.className = 'specialised-variations';
  tree.setAttribute('aria-label','Move variations');
  function build(lines, depth) {
    var groups = new Map();
    while (lines.length > 1) {
      groups.clear();
      lines.forEach(function (line) {
        var frame = line.frames[depth];
        var key = !frame ? 'end' : depth ? frame.label : frame.fen || line.size;
        if (!groups.has(key)) groups.set(key,[]);
        groups.get(key).push(line);
      });
      if (groups.size > 1) break;
      if (groups.has('end')) {
        groups.clear();
        lines.forEach(function (line) { groups.set(line,[line]); });
        break;
      }
      depth++;
    }
    var list = node('ul');
    groups.forEach(function (group) {
      var line = group[0], frame = line.frames[depth];
      var index = games.indexOf(line);
      var at = frame ? depth : depth-1;
      var label = index ? 'Variation ' + index : 'Main line';
      var item = node('li');
      var jump = button(label,function () { choose(line,at,jump); });
      buttons.push(jump);
      var move = frame ? depth + ' ' + frame.label : 'End at ' + at;
      jump.setAttribute('aria-label',label + ', move ' + move);
      item.append(jump,' · ' + move);
      if (group.length > 1) item.append(build(group,depth+1));
      list.append(item);
    });
    return list;
  }
  tree.append(build(games,0));
  return {tree:tree, mark:function (selected) {
    buttons.forEach(function (item) {
      item.setAttribute('aria-pressed',String(item === (selected || buttons[0])));
    });
  }};
}

export async function board(root, data) {
  var isGo = data.kind === 'sgf';
  check(data.variations === undefined || Array.isArray(data.variations));
  check(!data.variations || data.variations.length < 5);
  var records = [data].concat(data.variations || []);
  check(records.length <= 5);
  var games = [];
  for (var record of records) {
    for (var line of variations(record, isGo)) {
      check(games.length < 5);
      games.push(isGo ? go(line) : await chess(line));
    }
  }
  var game = games[0], step = 0, info = node('output'), analysis = node('output');
  var ctx = plot(root, 'Board position', 424,424);
  var details = node('details'), occupancy = node('p');
  details.append(node('summary', 'Board position'), occupancy);
  var names = {k:'king', q:'queen', r:'rook', b:'bishop', n:'knight', p:'pawn'};
  var slider = range('Move', game.frames.length-1,0,show);
  function show(i) {
    step = Math.max(0, Math.min(game.frames.length-1,i));
    slider.max = game.frames.length-1;
    slider.value = step;
    var n = game.size, frame = game.frames[step], w = 424/n;
    ctx.fillStyle = '#dbae73';
    ctx.fillRect(0,0,424,424);
    var occupied = [];
    frame.cells.forEach(function (piece,index) {
      var col = index%n, row = Math.floor(index/n), x = (col+.5)*w, y = (row+.5)*w;
      if (isGo) {
        ctx.fillStyle = '#60411f';
        ctx.fillRect(col ? col*w : x,y,col && col<n-1 ? w+1 : w/2,1);
        ctx.fillRect(x,row ? row*w : y,1,row && row<n-1 ? w+1 : w/2);
        if (piece) {
          var coordinate = String.fromCharCode(97+col,97+row);
          occupied.push(coordinate + ' ' + (piece === 'B' ? 'Black' : 'White') + ' stone');
          ctx.beginPath(); ctx.arc(x,y,w*.44,0,Math.PI*2);
          ctx.fillStyle = piece === 'B' ? '#111' : '#fff'; ctx.fill();
        }
      } else {
        ctx.fillStyle = (col+row)%2 ? '#729387' : '#e9ebd9';
        ctx.fillRect(col*w,row*w,w,w);
        if (piece) {
          occupied.push(piece.square + ' ' + (piece.color === 'w' ? 'White' : 'Black') + ' ' + names[piece.type]);
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '40px serif';
          var symbol = '♚♛♜♝♞♟'['kqrbnp'.indexOf(piece.type)];
          ctx.strokeStyle = '#131d24'; ctx.lineWidth = 2;
          ctx.strokeText(symbol,x,y);
          ctx.fillStyle = piece.color === 'w' ? 'white' : '#131d24'; ctx.fillText(symbol,x,y);
        }
      }
    });
    var label = (isGo ? 'Go (SGF coordinates)' : 'Chess') + ', ' + n + ' by ' + n + '. ';
    occupancy.textContent = label + (occupied.join(', ') || 'Empty board');
    ctx.canvas.setAttribute('aria-label', 'Board position. ' + occupancy.textContent);
    info.textContent = step + ' / ' + slider.max + ' · ' + frame.label;
    analysis.textContent = '';
    if (isGo && frame.captures) info.textContent += ' · Captures B ' + frame.captures.B + ' / W ' + frame.captures.W;
    if (!isGo && frame.repetitionDraw) analysis.textContent = 'Draw by threefold repetition';
  }
  if (games.length > 1) {
    var navigation = variationTree(games,function (line,at,jump) {
      game = line;
      navigation.mark(jump);
      show(at);
    });
    navigation.mark();
    root.append(navigation.tree);
  }
  var controls = [button('Previous',function () { show(step-1); }),slider,button('Next',function () { show(step+1); })];
  if (!isGo) controls.push(button('Analyse position',function () {
    var Chess = games[0].Chess;
    var current = new Chess(game.frames[step].fen);
    var legal = current.moves();
    var material = { p:1, n:3, b:3, r:5, q:9 };
    var balance = 0;
    current.board().forEach(function (row) { row.forEach(function (piece) {
      if (piece && material[piece.type]) balance += (piece.color === 'w' ? 1 : -1) * material[piece.type];
    }); });
    var mates = [];
    legal.forEach(function (move) {
      var played = current.move(move);
      if (current.isCheckmate()) mates.push(played.san);
      current.undo();
    });
    var facts = ['Turn: ' + (current.turn() === 'w' ? 'White' : 'Black'), 'Legal moves: ' + (legal.length ? legal.join(', ') : 'none'),
      'Material balance: ' + (balance > 0 ? '+' : '') + balance + ' (White perspective)',
      'Check: ' + current.isCheck(), 'Checkmate: ' + current.isCheckmate(), 'Stalemate: ' + current.isStalemate(), 'Draw: ' + (current.isDraw() || game.frames[step].repetitionDraw),
      'Mate in one: ' + (mates.length ? mates.join(', ') : 'none')];
    analysis.textContent = facts.join(' · ');
  }));
  controls.push(info,analysis);
  root.append.apply(root, controls);
  root.append(details);
  show(0);
  return isGo ? 'Go replay' : 'Chess replay';
}
