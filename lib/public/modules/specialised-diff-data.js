export function compute(data) {
  if (!data || typeof data.before !== 'string' || typeof data.after !== 'string') throw new Error('Invalid diff input');
  var a = data.before === '' ? [] : data.before.split('\n');
  var b = data.after === '' ? [] : data.after.split('\n');
  if (a.length > 500 || b.length > 500) throw new Error('Diff exceeds 500 lines');
  var lengths = Array.from({ length:a.length + 1 }, function () { return new Uint16Array(b.length + 1); });
  for (var i = a.length - 1; i >= 0; i--) {
    for (var j = b.length - 1; j >= 0; j--) {
      lengths[i][j] = a[i] === b[j] ? lengths[i+1][j+1] + 1 : Math.max(lengths[i+1][j], lengths[i][j+1]);
    }
  }
  var blocks = [], block;
  var i = 0, j = 0;
  while (i < a.length || j < b.length) {
    var same = a[i] === b[j];
    if (!block || block.same !== same) {
      block = { same:same, old:[], next:[] };
      blocks.push(block);
    }
    if (same) { block.old.push(a[i++]); block.next.push(b[j++]); }
    else if (j === b.length || (i < a.length && lengths[i+1][j] >= lengths[i][j+1])) block.old.push(a[i++]);
    else block.next.push(b[j++]);
  }
  return blocks;
}
