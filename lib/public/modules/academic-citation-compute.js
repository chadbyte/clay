import { scanBibtex, validateCitation, validateEntries, issuedDate, validCitationKey } from './answer-registry/citations.js';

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
  var {_graph, ...copy} = entry;
  return structuredClone(copy);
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
  var labels = entries.map(function (entry) { return entry['citation-key']; });
  var source = JSON.stringify(entries);
  // A long run of repeated characters must not create huge escape tokens.
  var reserved = new Set(source.toLowerCase().match(/claybibtex[0-9]+x/g));
  var index = 0, prefix;
  do { prefix = 'claybibtex' + index++ + 'x'; } while (reserved.has(prefix));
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
    // Keep identifiers out of the duplicate TeX howpublished field.
    ['DOI','URL'].forEach(function (key) {
      if (entries[i][key] === undefined) return;
      var value = entries[i][key];
      fields[key.toLowerCase()] = value;
      if (key === 'URL') delete fields.howpublished;
    });
    ['author','editor'].forEach(function (key) {
      if (entries[i][key]) fields[key] = entries[i][key].map(contributor).join(' and ');
    });
    return '@' + item.type + '{' + labels[i] + ',\n' + Object.keys(fields).map(function (key) {
      return '\t' + key + ' = {' + fields[key] + '},\n';
    }).join('') + '}\n\n';
  }).join('');
}

// Import only. The export check below uses this same bounded parser once.
function importReferences(Cite, input) {
  var scan, originals;
  if (input && input.bibtex !== undefined) {
    scan = scanBibtex(input.bibtex);
  } else {
    originals = validateCitation(input && input.csl, 'csl').map(function (entry) {
      var copy = referenceData(entry);
      if (entry.issued !== undefined) copy.issued = issuedDate(entry.issued);
      return copy;
    });
  }
  var cite = new Cite(scan ? scan.source : structuredClone(originals));
  var entries = cite.data.map(referenceData);
  if (entries.length !== (scan ? scan.records : originals).length) fail('Reference count changed');
  if (scan) {
    scan.records.forEach(function (record, i) {
      var key = entries[i]['citation-key'];
      if (key !== record.key && (key !== undefined || Object.keys(record.identifiers).length)) fail('Reference key changed');
      Object.assign(entries[i], record.identifiers);
    });
  }
  validateEntries(entries, !scan);
  if (JSON.stringify(entries).length > 524288) fail('Parsed citation data exceeds limit');
  cite.data = structuredClone(entries);
  return {cite: cite, originals: originals || entries};
}

function year(entry) {
  return entry.issued === undefined ? undefined : issuedDate(entry.issued)['date-parts'][0][0];
}

// Compare name parts separately so a move between given and family names
// cannot hide behind an unchanged display string. BibTeX can represent a
// single name in any one slot and folds dropping particles into given names.
function identity(person) {
  var given = [person.given, person['dropping-particle']].filter(Boolean).join(' ');
  var family = person.family || '';
  var particle = person['non-dropping-particle'] || '';
  var suffix = person.suffix || '';
  if (!particle && !suffix && (!given || !family)) {
    return [person.ORCID, person.literal || family || given];
  }
  return [person.ORCID, given, family, particle, suffix];
}

function sameContributors(first = [], second = []) {
  return first.length === second.length && first.every(function (person, i) {
    var a = identity(person), b = identity(second[i]);
    return a.length === b.length && a.every(function (part, j) { return part === b[j]; });
  });
}

function checkedExport(Cite, cite, originals) {
  cite.data = structuredClone(originals);
  uniqueLabels(cite);
  var keys = cite.data.map(function (entry) { return entry['citation-key']; });
  var source = bibtex(cite);
  // JSON escaping can exceed the academic renderer's 100000-character
  // input limit even when the raw file fits the scanner's 30000 limit.
  if (JSON.stringify({kind:'citation', rendererVersion:1, bibtex:source}).length > 100000) fail('Citation wrapper exceeds limit');
  var parsed = importReferences(Cite, {bibtex:source}).originals;
  if (parsed.length !== originals.length) fail('Reference count changed');
  originals.forEach(function (entry, i) {
    var back = parsed[i];
    if (back['citation-key'] !== keys[i] ||
        back.DOI !== entry.DOI || back.URL !== entry.URL ||
        !sameContributors(entry.author, back.author) ||
        !sameContributors(entry.editor, back.editor) ||
        (entry.title !== undefined && back.title !== entry.title) ||
        (entry.issued !== undefined && year(back) !== year(entry))) fail('Lossy BibTeX export');
  });
  return source;
}

export async function compute(input) {
  var Cite = (await import('../vendor/answer-citation.js')).Cite;
  if (!Cite) fail('Citation formatter unavailable');
  var {cite, originals} = importReferences(Cite, input);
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
  add('CSL JSON', JSON.stringify(originals, null, 2));
  try {
    add('BibTeX', checkedExport(Cite, cite, originals));
  } catch (error) {
    // The optional download must not displace valid styles or CSL data.
    delete formats.BibTeX;
  }
  return formats;
}
