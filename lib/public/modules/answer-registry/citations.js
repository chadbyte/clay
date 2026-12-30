function fail(message) {
  throw new Error(message);
}

// These patterns describe the same bounded export contract on every entry path.
var keyPattern = /^(?![%(])[^,\s"=@\\{}\x00-\x1f\x7f]+$/;
var identifierPattern = /^[^{}\\\s]*$/;
var particlePattern = /^(?![\s\S]*\b[aA][nN][dD]\b)[^,{}\\]*$/;

export function validCitationKey(value) {
  return typeof value === 'string' && keyPattern.test(value);
}

function bounded(value, depth) {
  if (depth > 12) fail('CSL nesting is too deep');
  if (typeof value === 'string') { if (value.length > 100000) fail('CSL value is too large'); return; }
  if (!value || typeof value !== 'object') return;
  var keys = Object.keys(value);
  if (keys.length > 200) fail('CSL object is too large');
  keys.forEach(function (key) { bounded(value[key], depth + 1); });
}

var nameStrings = ['family','given','literal','suffix','non-dropping-particle','dropping-particle','ORCID'];
var nameFlags = ['comma-suffix','static-ordering','parse-names'];
function contributors(values) {
  if (!Array.isArray(values) || values.length > 100) fail('Expected at most 100 CSL names');
  values.forEach(function (person) {
    if (!person || typeof person !== 'object' || Array.isArray(person)) fail('Invalid CSL contributor');
    Object.keys(person).forEach(function (key) {
      if (nameStrings.includes(key)) {
        if (typeof person[key] !== 'string') fail('Invalid CSL name text');
      } else if (!nameFlags.includes(key) || typeof person[key] !== 'boolean') fail('Unsupported CSL name field');
    });
    if (person['non-dropping-particle'] !== undefined && !particlePattern.test(person['non-dropping-particle'])) fail('Unsupported ambiguous name particle');
    // Presence matters: blank alternatives still change vendor formatting.
    var personalFields = ['family','given','suffix','non-dropping-particle','dropping-particle'];
    if (Object.hasOwn(person,'literal') && personalFields.some(function (key) {
      return Object.hasOwn(person,key);
    })) fail('Supply either literal or personal CSL name fields, not both');
    var personal = [person.family,person.given].some(function (value) { return typeof value === 'string' && !!value.trim(); });
    var literal = typeof person.literal === 'string' && !!person.literal.trim();
    if ((!personal && !literal) || (literal && personal)) fail('Expected a personal or literal CSL name');
  });
}

// Built-in strings supplied by the bundled Citation.js BibTeX parser.
// Tests compare every spelling and uppercase variant with that parser.
var builtInMacros = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec',
  'acmcs','acta','cacm','ibmjrd','ibmsj','ieeese','ieeetc','ieeetcad','ipl','jacm','jcss','scp',
  'sicomp','tocs','tods','tog','toms','toois','toplas','tcs'];

// Scan entry headers and field boundaries, leaving field interpretation to
// Citation.js. Nested braces, escaped characters and quoted commas are data.
export function scanBibtex(source) {
  if (typeof source !== 'string' || source.length > 30000 || !/^\s*@/.test(source)) fail('Invalid BibTeX input');
  var chunks = [], cursor = 0, resolved;
  var entries = [], ids = new Set(), i = 0;
  function whitespace() {
    while (i < source.length) {
      if (/\s/.test(source[i])) i++;
      else if (source[i] === '%') {
        while (i < source.length && source[i] !== '\n') i++;
      } else break;
    }
  }
  function atom() {
    whitespace();
    var opening = source[i];
    if (opening === '{' || opening === '"') {
      var depth = opening === '{' ? 1 : 0;
      i++;
      var start = i;
      while (i < source.length) {
        var character = source[i++];
        if (character === '\\') {
          if (i >= source.length) fail('Invalid BibTeX escape');
          i++;
        } else if (character === '{') depth++;
        else if (character === '}') {
          if (!depth) fail('Unbalanced BibTeX value');
          depth--;
          if (opening === '{' && !depth) return source.slice(start,i-1);
        } else if (character === '"' && opening === '"' && !depth) return source.slice(start,i-1);
      }
      fail('Unclosed BibTeX value');
    }
    var token = /^[^\s#={},"()]+/.exec(source.slice(i));
    if (!token) fail('Expected BibTeX value');
    var word = token[0];
    if (/^-?\d+$/.test(word)) {
      var numeric = Number(word);
      if (!Number.isFinite(numeric) || BigInt(numeric) !== BigInt(word)) fail('Unrepresentable BibTeX integer');
    } else if (!builtInMacros.includes(word.toLowerCase())) fail('Unresolved BibTeX macro');
    i += word.length;
    var month = builtInMacros.slice(0,12).indexOf(word.toLowerCase());
    if (numeric !== undefined) return String(numeric);
    if (month >= 0) return String(month+1).padStart(2,'0');
    // Journal abbreviations still need vendor expansion.
    resolved = false;
    return word;
  }
  function value() {
    var result = atom();
    whitespace();
    while (source[i] === '#') {
      i++;
      result += atom();
      whitespace();
    }
    if (source[i] !== ',' && source[i] !== '}') fail('Expected BibTeX field separator');
    return result;
  }
  while (i < source.length) {
    if (source[i] !== '@') { i++; continue; }
    // The bundled formatter recognises brace-delimited entries only.
    var header = /^@([a-z]+)\s*\{\s*((?![%(])[^,\s"=@\\{}]+)\s*,/i.exec(source.slice(i));
    if (!header) fail('Invalid BibTeX entry header');
    if (ids.has(header[2])) fail('Expected unique reference IDs');
    ids.add(header[2]);
    if (!citationSchemas.bibtex.allowedDirectives.includes(header[1].toLowerCase())) fail('Unsupported BibTeX directive');
    if (entries.length >= 30) fail('Expected 1 to 30 references');
    var record = {key:header[2], identifiers:{}};
    entries.push(record);
    var protectedFields = [];
    i += header[0].length;
    var fields = new Set(), dates = {}, closed = false;
    while (i < source.length) {
      whitespace();
      if (source[i] === '}') { closed = true; i++; break; }
      var field = /^([a-zA-Z_][a-zA-Z0-9_:+-]*)\s*=\s*/.exec(source.slice(i));
      if (!field) fail('Invalid BibTeX field');
      var key = field[1].toLowerCase();
      if (fields.has(key)) fail('Expected unique BibTeX fields');
      fields.add(key);
      var start = i;
      i += field[0].length;
      resolved = true;
      var text = value();
      var identifier = key === 'doi' || key === 'url';
      if (identifier) {
        if (!resolved || !identifierPattern.test(text)) fail('Unsupported BibTeX identifier');
        record.identifiers[key.toUpperCase()] = text;
      }
      if (identifier || (key === 'howpublished' && resolved)) {
        protectedFields.push({key:key, text:text, start:start, end:source[i] === ',' ? i+1 : i});
      }
      if (['date','year','month','day'].includes(key)) dates[key] = text.trim();
      if (source[i] === ',') i++;
      else if (source[i] === '}') { closed = true; i++; break; }
      else fail('Unclosed BibTeX entry');
    }
    if (!closed) fail('Unclosed BibTeX entry');
    bibtexDate(dates);
    // Older exports repeated the URL as TeX in howpublished. Shield only
    // that duplicate, leaving unrelated publication details to the parser.
    protectedFields.forEach(function (field) {
      if (field.key === 'howpublished' && field.text !== record.identifiers.URL) return;
      chunks.push(source.slice(cursor,field.start));
      cursor = field.end;
    });
  }
  if (!entries.length) fail('Expected 1 to 30 references');
  chunks.push(source.slice(cursor));
  return {source:chunks.join('').trim(), records:entries};
}

// Resolve supported date atoms before Citation.js can discard invalid parts.
function bibtexDate(fields) {
  if (!Object.keys(fields).length) return;
  if (fields.date !== undefined && fields.date.startsWith('-')) fail('Use a negative BibTeX year with optional month/day for BCE dates');
  var parts = fields.date === undefined ? [] : issuedDate({raw:fields.date})['date-parts'][0].slice();
  function set(index, text) {
    if (!/^-?\d+$/.test(text)) fail('Expected an integer BibTeX date component');
    var n = Number(text);
    if (fields.date !== undefined && parts[index] === undefined) fail('Put all date components in the BibTeX date field');
    if (parts[index] !== undefined && parts[index] !== n) fail('Conflicting BibTeX dates');
    parts[index] = n;
  }
  if (fields.year !== undefined) set(0,fields.year);
  if (fields.month !== undefined) {
    var months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
    var month = /^([a-z]+)(?:\s+(\d+))?$/i.exec(fields.month);
    if (month) {
      var index = months.findIndex(function (name) { return name === month[1].toLowerCase() || name.slice(0,3) === month[1].toLowerCase(); });
      if (index < 0) fail('Unsupported BibTeX month');
      set(1,String(index+1));
      if (month[2] !== undefined) set(2,month[2]);
    } else set(1,fields.month);
  }
  if (fields.day !== undefined) set(2,fields.day);
  // Array holes must not pass the ordinary date-parts integer check.
  if (parts[0] === undefined || (parts.length === 3 && parts[1] === undefined)) fail('BibTeX month/day requires a complete date');
  issuedDate({'date-parts':[parts]});
}

// Only single calendar dates can round-trip through the bundled BibTeX exporter.
// Preserve the original CSL object; formatting uses this normalised copy.
export function issuedDate(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('Expected an issued date object');
  var keys = Object.keys(value);
  if (keys.length !== 1) fail('Supply one issued date representation');
  var parts;
  if (keys[0] === 'literal' || keys[0] === 'raw') {
    var text = value[keys[0]];
    if (typeof text !== 'string' || !/^-?\d{1,6}(?:-\d{2}(?:-\d{2})?)?$/.test(text)) fail('Use a year or ISO calendar date for issued');
    var match = /^(-?\d+)(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(text);
    parts = match.slice(1).filter(function (part) { return part !== undefined; }).map(Number);
  } else if (keys[0] === 'date-parts' && Array.isArray(value['date-parts']) && value['date-parts'].length === 1) {
    parts = value['date-parts'][0];
    if (!Array.isArray(parts) || !parts.length || parts.length > 3) fail('Expected one calendar date');
    parts = parts.map(function (part) {
      if (typeof part !== 'number' && (typeof part !== 'string' || !/^-?\d+$/.test(part))) fail('Expected integer date parts');
      return Number(part);
    });
  } else fail('Use one date-parts calendar date; date ranges are not exportable');
  if (parts[0] === 0) fail('Year zero cannot be represented consistently; use a nonzero BCE or CE year');
  if (!parts.every(Number.isSafeInteger) || Math.abs(parts[0]) > 999999) fail('Invalid issued year');
  if (parts.length > 1 && (parts[1] < 1 || parts[1] > 12)) fail('Invalid issued month');
  var leap = parts[0] % 4 === 0 && (parts[0] % 100 !== 0 || parts[0] % 400 === 0);
  var days = [31,leap ? 29 : 28,31,30,31,30,31,31,30,31,30,31];
  if (parts.length > 2 && (parts[2] < 1 || parts[2] > days[parts[1]-1])) fail('Invalid issued day');
  return {'date-parts':[parts]};
}

export function validateEntries(entries, requireTitle) {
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
    if (Object.hasOwn(entry, 'citation-key') && !validCitationKey(entry['citation-key'])) fail('Invalid citation key');
    ['DOI','URL'].forEach(function (key) {
      if (entry[key] !== undefined && (typeof entry[key] !== 'string' || !identifierPattern.test(entry[key]))) fail('Unsupported BibTeX identifier');
    });
    bounded(entry, 0);
    if (entry.issued !== undefined) issuedDate(entry.issued);
    ['author','editor'].forEach(function (key) { if (entry[key] !== undefined) contributors(entry[key]); });
    if (Array.isArray(entry.page) && entry.page.length > 100) fail('Too many CSL pages');
  });
}

export function validateCitation(value, format) {
  if (format === 'doi') {
    if (typeof value !== 'string' || value.length > 200 || !/^10\.\d{4,9}\/[\x21-\x7E]+$/.test(value.trim())) fail('Invalid DOI');
    return value.trim();
  }
  if (format === 'bibtex' && typeof value !== 'string') fail('Invalid BibTeX input');
  if (format === 'csl' && (!value || typeof value !== 'object')) fail('Expected CSL references');
  var source = value;
  if (typeof source === 'string') {
    scanBibtex(source);
  } else {
    validateEntries(Array.isArray(source) ? source : [source], true);
  }
  return typeof source === 'string' ? source.trim() : Array.isArray(source) ? source : [source];
}

var contributor = {type:'object',personalOrLiteral:true,additionalProperties:false,properties:Object.fromEntries(
  nameStrings.map(function (key) { return [key,{type:'string'}]; }).concat(nameFlags.map(function (key) { return [key,{type:'boolean'}]; }))
)};
contributor.properties['non-dropping-particle'].pattern = particlePattern.source;
var reference = {type:'object',required:['title'],properties:{
  title:{type:'string',minLength:1,maxLength:100000},
  'citation-key':{type:'string',pattern:keyPattern.source},
  DOI:{type:'string',pattern:identifierPattern.source},URL:{type:'string',pattern:identifierPattern.source},
  id:{type:['string','number'],minLength:1},
  issued:{type:'object',representations:['date-parts','literal','raw'],singleCalendarDate:true,yearRange:[-999999,999999],excludedYears:[0],textFormat:'year or ISO YYYY-MM-DD',properties:{literal:{type:'string'},raw:{type:'string'},'date-parts':{type:'array'}},additionalProperties:false},
  author:{type:'array',maxItems:100,items:contributor},editor:{type:'array',maxItems:100,items:contributor}
}};
export var citationSchemas = {
  doi:{type:'string',format:'doi',minLength:1,maxLength:200,pattern:'^\\s*10\\.\\d{4,9}/[\\x21-\\x7E]+\\s*$'},
  bibtex:{type:'string',format:'bibtex',minLength:1,maxLength:30000,maxReferences:30,uniqueEntryKeys:true,uniqueFieldsCaseInsensitive:true,entryDelimiter:"braces",calendarFields:['date','year','month','day'],dateYearRange:[1,999999],bceFields:['year','month','day'],consistentCalendarComponents:true,monthNames:'English short or full name, optionally followed by day',fieldPattern:'^[a-zA-Z_][a-zA-Z0-9_:+-]*$',keyPattern:'^(?![%(])[^,\\s"=@\\\\{}]+$',valueGrammar:["braced","quoted","bare","# concatenation"],allowStringMacros:false,builtInMacros:builtInMacros,bareIntegerPattern:'^-?[0-9]+$',exactIntegerConversion:true,pattern:'^\\s*@',allowedDirectives:['article','book','inbook','incollection','inproceedings','conference','phdthesis','mastersthesis','techreport','misc','unpublished','proceedings','manual','report','online','software','dataset','thesis','inreference','collection']},
  csl:{type:['object','array'],format:'csl',items:reference,required:reference.required,properties:reference.properties,minItems:1,maxItems:30,uniqueStringIds:true,maxNames:100,maxPages:100,maxDepth:12,maxPropertiesPerObject:200,maxStringLength:100000}
};
