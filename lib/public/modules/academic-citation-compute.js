import { validateCitation, validateEntries, issuedDate, validCitationKey } from './answer-registry/citations.js';

function fail(message) { throw new Error(message); }

// Citation.js can derive the same label for different editions. Reserve all
// original labels first so a generated suffix cannot displace another key.
function uniqueLabels(cite) {

  var labels = cite.format('bibtex', { format:'object' });
  labels.forEach(function (item, i) { if (cite.data[i]['citation-key']) item.label = cite.data[i]['citation-key']; });
  labels.forEach(function (item, i) { if (!validCitationKey(item.label)) item.label = 'reference' + (i + 1); });
  var owners = new Map();
  labels.forEach(function (item, i) {
    var key = item.label.toLowerCase();
    var prior = owners.get(key);
    if (prior === undefined || (cite.data[i]['citation-key'] === item.label &&
        cite.data[prior]['citation-key'] !== labels[prior].label)) owners.set(key, i);
  });
  labels.forEach(function (item, i) {
    if (owners.get(item.label.toLowerCase()) === i) { cite.data[i]['citation-key'] = item.label; return; }
    var suffix = 2;
    var label;
    do { label = item.label + '_' + suffix++; } while (owners.has(label.toLowerCase()));
    owners.set(label.toLowerCase(), i);
    cite.data[i]['citation-key'] = label;
  });
}

// Parser provenance can contain the complete previous input. It is not CSL
// reference data and must not become a recursively growing export.
function referenceData(entry) {
  var copy = Object.assign({}, entry);
  delete copy._graph;
  return copy;
}

// Encode literal text once, after vendor field mapping. Braces also prevent
// TeX quote/dash ligatures from changing punctuation during reimport.
function literalText(value) {
  var commands = {
    '\\':'textbackslash', '{':'textbraceleft', '}':'textbraceright',
    '$':'textdollar', '_':'textunderscore', '~':'textasciitilde',
    '^':'textasciicircum', "'":'textquotesingle',
    '<':'textless', '>':'textgreater', '|':'textbar'
  };
  commands[String.fromCharCode(96)] = 'textasciigrave';
  return value.replace(/[\\{}$&_#%~^'<>\x60|-]/g, function (character) {
    if (character === '-') return '{-}';
    return commands[character] ? '\\' + commands[character] + '{}' : '\\' + character;
  });
}

function contributor(person) {
  function group(value) {
    if (!value) return '';
    if (/^[A-Z][a-zA-Z]*(?: [A-Z][a-zA-Z]*)*$/.test(value) && !/\band\b/i.test(value)) return value;
    return '{' + literalText(value) + '}';
  }
  if (person.literal !== undefined) return '{' + literalText(person.literal) + '}';
  // BibTeX has no dropping-particle slot; preserve it after the given name.
  var given = [person.given, person['dropping-particle']].filter(Boolean).join(' ');
  var family = group(person.family);
  var particle = person['non-dropping-particle'];
  if (particle) family = literalText(particle) + ' ' + family;
  if (!given && !person.suffix) return particle ? family : '{' + literalText(person.family || '') + '}';
  return family + ', ' + (person.suffix ? group(person.suffix) + ', ' : '') + group(given);
}

// Let Citation.js map supported CSL fields, while shielding literal characters
// from transliteration and TeX interpretation. Names need field-aware grouping:
// a comma or "and" inside a name must not become a contributor separator.
function bibtex(cite) {
  var entries = cite.data;
  var labels = cite.format('bibtex', {format:'object'}).map(function (item, i) { return entries[i]['citation-key'] || item.label; });
  var source = JSON.stringify(entries);
  var prefix = 'claybibtex';
  while (source.toLowerCase().includes(prefix)) prefix += 'x';
  var characters = [], tokens = new Map();
  function protect(value) {
    return value.replace(/[^\x00-\x7f]|[\\{}$&_#%~^'<>\x60|-]/gu, function (character) {
      if (!tokens.has(character)) {
        tokens.set(character, prefix + characters.length + 'end');
        characters.push(character);
      }
      return tokens.get(character);
    });
  }
  cite.data = JSON.parse(source, function (key, value) {
    return typeof value === 'string' && key !== 'type' ? protect(value) : value;
  });
  // Freeze every original unique key, not just keys that required a suffix.
  cite.data.forEach(function (entry, i) { entry['citation-key'] = labels[i]; });
  var mapped = cite.format('bibtex', {format:'object'});
  var pattern = new RegExp(prefix + '(\\d+)end', 'g');
  return mapped.map(function (item, i) {
    var fields = item.properties;
    Object.keys(fields).forEach(function (key) {
      fields[key] = String(fields[key]).replace(pattern, function (_, index) {
        return literalText(characters[Number(index)]);
      });
    });
    // Identifier fields are verbatim in the bundled BibTeX parser, not TeX text.
    ['DOI','URL'].forEach(function (key) {
      if (entries[i][key] === undefined) return;
      var value = entries[i][key];
      fields[key.toLowerCase()] = value;
      if (key === 'URL' && fields.howpublished !== undefined) fields.howpublished = value;
    });
    ['author','editor'].forEach(function (key) {
      if (entries[i][key]) fields[key] = entries[i][key].map(contributor).join(' and ');
    });
    return '@' + item.type + '{' + labels[i] + ',\n' + Object.keys(fields).map(function (key) {
      return '\t' + key + ' = {' + fields[key] + '},\n';
    }).join('') + '}\n\n';
  }).join('');
}

export async function compute(input) {
  var source = input && input.bibtex !== undefined ? input.bibtex : input && input.csl;
  source = validateCitation(source, input && input.bibtex !== undefined ? 'bibtex' : 'csl');
  var Cite = (await import('../vendor/answer-citation.js')).Cite;
  if (!Cite) fail('Citation formatter unavailable');
  if (typeof source !== 'string') source = source.map(function (entry) {
    var copy = referenceData(entry);
    if (entry.issued !== undefined) copy.issued = issuedDate(entry.issued);
    return copy;
  });
  var cite = new Cite(source);
  var entries = cite.data.map(referenceData);
  cite.data = entries;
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
  add('BibTeX', bibtex(cite));
  add('CSL JSON', csl);
  return formats;
}
