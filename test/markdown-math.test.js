var test = require('node:test');
var assert = require('node:assert/strict');
var marked = require('marked');

var extensions;
test.before(async function () {
  var math = await import('../lib/public/modules/markdown-math.js');
  extensions = math.mathExtensions(marked);
});

function parse(text, mode) {
  return marked.parse(text, { extensions: extensions, mathMode: mode || 'render' });
}

test('math reaches the renderer before emphasis and backslash escapes', function () {
  var html = parse('Compare $z^*$ and $w^*$ with \\(a_b + c_d\\) and $\\{a\\} \\\\ b$.');
  assert.equal((html.match(/class="clay-math"/g) || []).length, 4);
  assert.doesNotMatch(html, /<em>/);
  assert.ok(html.includes('\\(a_b + c_d\\)'));
  assert.ok(html.includes('$\\{a\\} \\\\ b$'));
  assert.ok(parse('$x + \\$2$').includes('>$x + \\$2$</span>'));
});

test('display delimiters protect multiline TeX from Markdown block syntax', function () {
  var html = parse('Before\n$$\na_b\n- c_d\n$$\nAfter\n\n\\[x < y\\]');
  assert.equal((html.match(/clay-math-display/g) || []).length, 2);
  assert.ok(html.includes('$$\na_b\n- c_d\n$$</span>'));
  assert.ok(html.includes('\\[x &lt; y\\]'));
  assert.match(html, /<p>After<\/p>/);
});

test('currency, shell variables, escaped dollars and code stay literal', function () {
  var text = 'Pay $5 and $10, or \\$20. Run $HOME and $PATH, then $HOME/$USER. \x60$x$\x60\n\n' +
    '\x60\x60\x60sh\necho "$HOME" "$x$" "$$"\n\x60\x60\x60';
  assert.equal(parse(text), marked.parse(text));
  assert.equal(parse('$x$2 and $ y $'), marked.parse('$x$2 and $ y $'));
  assert.equal((parse('$5 and $10 then $x$').match(/class="clay-math"/g) || []).length, 1);
});

test('unclosed shell references leave subsequent Markdown intact', function () {
  ['Check ${HOME} and [help](https://example.org)', '$API_KEY then **restart**',
    '$my_var/path and *more*'].forEach(function (source) {
    assert.equal(parse(source), marked.parse(source));
    assert.equal(parse(source, 'source'), marked.parse(source));
  });
  assert.match(parse('$x_1 + y_2$'), /class="clay-math"/);
});

test('partial formulas remain text and never consume a later code span', function () {
  ['\\(x_1', '\\[a_b', '$$\\frac{1}', '$x^', '$x_1 + y_2'].forEach(function (source) {
    assert.equal(parse(source).trim(), '<p>' + source + '</p>');
  });
  assert.match(parse('$x^ and \x60code\x60'), /<code>code<\/code>/);
  assert.doesNotMatch(parse('$' + 'a'.repeat(9000) + '$'), /clay-math/);
});

test('restricted views preserve escaped source and ordinary parses stay independent', function () {
  var text = '\\(a_b + c_d\\) and $z^*$ and $w^*$';
  assert.equal(parse(text, 'source').trim(), '<p>' + text + '</p>');
  assert.doesNotMatch(parse('$<img src=x onerror=bad()>$'), /<img/);
  assert.doesNotMatch(marked.parse('$x$'), /clay-math/);
});
