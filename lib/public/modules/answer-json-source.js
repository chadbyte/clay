// Walk a syntax-checked JSON document in source order. JSON.parse alone
// collapses duplicate names and rounds numbers before a view can copy them.
export function inspectJson(source, parsed, options) {
  var tokens = /"(?:[^"\\]|\\.)*"|[{}[\]]|[^\s,:{}[\]"]+/g;
  function next() {
    var match = tokens.exec(source);
    if (!match) throw Error('Invalid JSON token');
    return match[0];
  }
  function visit(value, token, depth) {
    if (depth > 48) throw Error('JSON too deep');
    if (token === '{') {
      var start = tokens.lastIndex - 1;
      var names = new Set();
      for (var key = next(); key !== '}'; key = next()) {
        var name = JSON.parse(key);
        if (names.has(name)) throw Error('Duplicate JSON key');
        names.add(name);
        value[name] = visit(value[name], next(), depth+1);
      }
      if (options.sources && value.kind === 'json') {
        options.sources.set(value, [start, tokens.lastIndex]);
      }
    } else if (token === '[') {
      for (var i = 0; i < value.length; i++) value[i] = visit(value[i], next(), depth+1);
      if (next() !== ']') throw Error('Invalid array');
    } else if (typeof value === 'number' && options.number) {
      if (!Number.isFinite(value)) throw Error('Invalid number');
      return options.number(token);
    }
    return value;
  }
  return visit(parsed, next(), 0);
}
