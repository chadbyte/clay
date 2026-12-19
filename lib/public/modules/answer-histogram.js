// Choose a readable decimal bin width. Only the choice of width tolerates
// rounding in the span. Membership always compares the original sample
// directly with the same numeric edges that are displayed to the reader.
export function histogram(values) {
  var low = Math.min(...values), high = Math.max(...values);
  var target = (high - low || Math.abs(low) || 1) / 10;
  if (target < 10 * Number.MIN_VALUE ||
      target < Math.max(Math.abs(low), Math.abs(high)) * Number.EPSILON) throw Error('Collapsed histogram');
  var exponent = Math.floor(Math.log10(target));
  var unit = Number('1e' + exponent);
  var factor = [1,2,5,10].find(function (n) {
    return n * unit >= target * (1 - 4 * Number.EPSILON);
  }) || 10;
  var step = factor * unit;
  var index = Math.floor(low / step);
  function edge(i) {
    return Number(String(i * factor) + 'e' + exponent);
  }
  if (edge(index) > low) index--;
  if (edge(index+1) <= low) index++;
  if (edge(index) > low) throw Error('Invalid histogram range');
  var bins = [];
  do {
    var x = edge(index), end = edge(++index);
    if (!(end > x) || bins.length >= 12) throw Error('Collapsed histogram');
    bins.push({x:x,end:end,count:0});
  } while (end < high);
  values.forEach(function (value) {
    var bin = bins.find(function (row) { return value < row.end; }) || bins[bins.length-1];
    bin.count++;
  });
  return bins.filter(function (bin) { return bin.count; }).map(function (bin) {
    bin.reading = 'x (binned): ' + bin.x + ' – ' + bin.end + '; Count of Records: ' + bin.count;
    return bin;
  });
}
