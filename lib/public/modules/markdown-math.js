import { escapeHtml } from './utils.js';

// Keep the Markdown extension local to a single parse. Other Markdown views
// share the global Marked instance and its link renderer.
var extensions;
var delimiters = { '$': '$', '$$': '$$', '\\(': '\\)', '\\[': '\\]' };
var maxLength = 8192;

function scan(source, block) {
  var open = source.startsWith('$$') ? '$$' : source[0] === '$' ? '$' : source.slice(0, 2);
  var close = delimiters[open];
  if (!close) return;
  var display = open === '$$' || open === '\\[';
  if (block && !display) return;
  if (open === '$' && (!source[1] || /\s/.test(source[1]))) return;
  // A typical unquoted shell path can contain adjacent variables.
  if (open === '$' && /^\$[A-Za-z_]\w*[/:.-]+\$[A-Za-z_]/.test(source)) return;
  var end = Math.min(source.length, maxLength);
  for (var i = open.length; i < end; i++) {
    var ch = source[i];
    if (ch === '`' || (ch === '\n' && (!display || source[i + 1] === '\n'))) return;
    if (source.startsWith(close, i)) {
      if (open === '$' && (/\s/.test(source[i - 1]) || /\d/.test(source[i + 1]))) return;
      var tex = source.slice(open.length, i);
      if (!tex.trim()) return;
      var raw = source.slice(0, i + close.length);
      if (block && !/^[ \t]*(?:\n|$)/.test(source.slice(raw.length))) return;
      // Marked can append a paragraph newline to a block token's raw field.
      return { type: 'clayMath', raw: raw, source: raw, display: display };
    }
    if (ch === '\\' && source[i + 1] && source[i + 1] !== '\n') i++;
  }
  if (open === '$' && /^\$(?:\{[A-Za-z_][^}\n]*\}|[A-Za-z_]\w*(?=\s|[./:,-]|$))/.test(source)) return;
  // Preserve unfinished TeX verbatim during streaming. Never consume the
  // rest of a paragraph for a price or an ordinary shell variable.
  if (!block && source.length <= maxLength && (open !== '$' || /^[$][^\s]*[\\^_{}]/.test(source))) {
    return { type: 'clayMath', raw: source };
  }
}

export function mathExtensions(marked) {
  if (!extensions) {
    extensions = new marked.Marked({ extensions: [
      {
        name: 'clayMath', level: 'inline',
        start: function (src) { return src.search(/\$|\\[([]/); },
        tokenizer: function (src) { return scan(src, false); },
        renderer: function (token) {
          var source = escapeHtml(token.source || token.raw);
          if (!token.source || this.parser.options.mathMode !== 'render') return source;
          return '<span class="clay-math' + (token.display ? ' clay-math-display' : '') + '">' + source + '</span>';
        }
      },
      {
        name: 'clayDisplayMath', level: 'block',
        start: function (src) {
          var pos = src.search(/\n(?:\$\$|\\\[)/);
          return pos < 0 ? -1 : pos + 1;
        },
        tokenizer: function (src) { return scan(src, true); }
      }
    ] }).defaults.extensions;
  }
  return extensions;
}

// No maths assets on the ordinary pane startup path. A failed request leaves
// the original delimiters visible, including when replaying saved history.
var loading, chemistry;
var waiting = new WeakSet();
var cache = new Map();
var base = 'https://cdn.jsdelivr.net/npm/katex@0.19.1/dist/';

function asset(tag, file, hash) {
  return new Promise(function (resolve, reject) {
    var el = document.createElement(tag);
    el.crossOrigin = 'anonymous';
    el.integrity = 'sha384-' + hash;
    if (tag === 'link') {
      el.rel = 'stylesheet';
      el.href = base + file;
    } else {
      el.src = base + file;
    }
    el.onload = resolve;
    el.onerror = reject;
    document.head.appendChild(el);
  });
}

function render(node) {
  var source = node.textContent;
  var open = source.startsWith('$$') ? '$$' : source.slice(0, 1) === '$' ? '$' : source.slice(0, 2);
  if (!delimiters[open] || !source.endsWith(delimiters[open]) || source.length > maxLength) return;
  var html = cache.get(source);
  if (html === undefined) {
    try {
      html = DOMPurify.sanitize(window.katex.renderToString(source.slice(open.length, -open.length), {
        displayMode: open === '$$' || open === '\\[',
        trust: false, throwOnError: true, maxExpand: 500, maxSize: 20
      }));
    } catch (error) {
      html = '';
    }
    if (html && html.length < 65536) {
      if (cache.size >= 128) cache.delete(cache.keys().next().value);
      cache.set(source, html);
    }
  }
  if (html) node.innerHTML = html;
}

export function renderChatMath(root) {
  if (waiting.has(root) || !root.querySelector('.clay-math')) return;
  if (!loading) {
    loading = Promise.all([
      asset('link', 'katex.min.css', 'WwGtaC6ywCHxA5cstpj/3+xIZvTez8dq2IcBQaXRkenHZ7FVVq1ZROtURwfbtTlG'),
      asset('script', 'katex.min.js', 'a1WQdjRj162i159OYq041X6I4K8NenkrI09LlPmiHg0YOb7CR+wJOraXwK9abpnE')
    ]);
  }
  waiting.add(root);
  loading.then(function () {
    if (!Array.from(root.querySelectorAll('.clay-math')).some(function (el) { return /\\(?:ce|pu)\s*\{/.test(el.textContent); })) return;
    if (!chemistry) chemistry = asset('script', 'contrib/mhchem.min.js', 'fB8BH//9nBzROkMUsu/Dr35jWHIbnKesUo9rW0hfEgw8mZGnkAyBAjKX9F98OVuo')
      .catch(function () { chemistry = null; });
    return chemistry;
  }).then(function () {
    waiting.delete(root);
    root.querySelectorAll('.clay-math').forEach(render);
  }, function () { waiting.delete(root); });
}
