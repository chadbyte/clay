function fail(message) {
  throw new Error(message);
}

function bounded(value, depth) {
  if (depth > 12) fail('CSL nesting is too deep');
  if (typeof value === 'string') { if (value.length > 100000) fail('CSL value is too large'); return; }
  if (!value || typeof value !== 'object') return;
  var keys = Object.keys(value);
  if (keys.length > 200) fail('CSL object is too large');
  keys.forEach(function (key) { bounded(value[key], depth + 1); });
}

function validateEntries(entries, requireTitle) {
  if (!Array.isArray(entries) || !entries.length || entries.length > 30) fail('Expected 1 to 30 references');
  var ids = new Set();
  entries.forEach(function (entry) {
    if (!entry || typeof entry !== 'object') fail('Expected citation objects');
    if (entry.id !== undefined) {
      if (typeof entry.id !== 'string' && !Number.isFinite(entry.id)) fail('Invalid reference ID');
      var id = String(entry.id);
      if (!id.trim() || ids.has(id)) fail('Expected unique reference IDs');
      ids.add(id);
    }
    if (requireTitle && (typeof entry.title !== 'string' || !entry.title.trim())) fail('Expected CSL references with titles');
    bounded(entry, 0);
    if (Array.isArray(entry.author) && entry.author.length > 100) fail('Too many CSL names');
    if (Array.isArray(entry.editor) && entry.editor.length > 100) fail('Too many CSL names');
    if (Array.isArray(entry.page) && entry.page.length > 100) fail('Too many CSL pages');
  });
}

// Citation.js can derive the same label for different editions. Reserve all
// original labels first so a generated suffix cannot displace another key.
function uniqueLabels(cite) {
  if (cite.data.length < 2) return;
  var labels = cite.format('bibtex', { format:'object' });
  var owners = new Map();
  labels.forEach(function (item, i) {
    var key = item.label.toLowerCase();
    var prior = owners.get(key);
    if (prior === undefined || (cite.data[i]['citation-key'] === item.label &&
        cite.data[prior]['citation-key'] !== labels[prior].label)) owners.set(key, i);
  });
  labels.forEach(function (item, i) {
    if (owners.get(item.label.toLowerCase()) === i) return;
    var suffix = 2;
    var label;
    do { label = item.label + '_' + suffix++; } while (owners.has(label.toLowerCase()));
    owners.set(label.toLowerCase(), i);
    cite.data[i]['citation-key'] = label;
  });
}

export async function compute(input) {
  var source = input && input.bibtex !== undefined ? input.bibtex : input && input.csl;
  if (typeof source === 'string') {
    if (source.length > 30000 || !/^\s*@/.test(source) || /@string\s*[({]/i.test(source)) fail('Invalid BibTeX input');
    var directives = source.match(/@[a-z]+\s*[({]/gi) || [];
    if (directives.some(function (entry) { return !/^@(article|book|inbook|incollection|inproceedings|conference|phdthesis|mastersthesis|techreport|misc|unpublished|proceedings|manual|report|online|software|dataset|thesis|inreference|collection)\s*[({]/i.test(entry); })) fail('Unsupported BibTeX directive');
    if (!directives.length || directives.length > 30) fail('Expected 1 to 30 references');
  } else {
    if (!Array.isArray(source) || !source.length || source.length > 30) fail('Expected 1 to 30 references');
    validateEntries(source, true);
  }
  var Cite = (await import('../vendor/answer-citation.js')).Cite;
  if (!Cite) fail('Citation formatter unavailable');
  var cite = new Cite(source);
  var entries = cite.data;
  validateEntries(entries, typeof source !== 'string');
  if (JSON.stringify(entries).length > 524288) fail('Parsed citation data exceeds limit');
  var formats = {};
  function add(key, value) {
    if (typeof value !== 'string') fail('Invalid citation output');
    formats[key] = value;
    var total = JSON.stringify(formats).length;
    if (total > 524288) fail('Citation output exceeds limit');
  }
  add('APA', cite.format('bibliography', { format:'text', template:'apa' }));
  add('MLA', cite.format('bibliography', { format:'text', template:'mla' }));
  add('Chicago', cite.format('bibliography', { format:'text', template:'chicago' }));
  var csl = JSON.stringify(entries, null, 2);
  uniqueLabels(cite);
  add('BibTeX', cite.format('bibtex'));
  add('CSL JSON', csl);
  return formats;
}
