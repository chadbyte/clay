import { node, button, download } from './answer-view.js';
import { runCalculation } from './answer-calculation.js';

function text(value, limit) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) throw new Error('Invalid text');
  return value.trim();
}

async function citation(root, spec) {
  if (spec.doi !== undefined) return doiLookup(root, spec);
  var input = spec.bibtex !== undefined ? text(spec.bibtex, 30000) : spec.csl;
  if (spec.bibtex !== undefined && input.charAt(0) !== '@') throw new Error('Expected BibTeX input');
  if (spec.bibtex === undefined && !Array.isArray(input)) input = [input];
  if (spec.bibtex === undefined && (!Array.isArray(input) || !input.length || input.length > 30 ||
      input.some(function (entry) { return !entry || typeof entry !== 'object' || typeof entry.title !== 'string' || !entry.title.trim(); }))) {
    throw new Error('Expected 1 to 30 CSL references with titles');
  }
  var formats = await runCalculation('citation', spec.bibtex !== undefined ? { bibtex:input } : { csl:input }, root.previewController && root.previewController.signal);
  var select = node('select');
  select.setAttribute('aria-label', 'Citation format');
  Object.keys(formats).forEach(function (name) { select.appendChild(node('option', name)); });
  var result = node('p', formats.APA);
  result.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere';
  var status = node('output');
  select.onchange = function () { result.textContent = formats[select.value]; status.textContent = ''; };
  root.append(select, button('Copy citation', async function () {
    try {
      await navigator.clipboard.writeText(result.textContent);
      status.textContent = 'Copied';
    } catch (error) { status.textContent = 'Copy unavailable. Select the text manually.'; }
  }), button('Download BibTeX', function () { download(formats.BibTeX, 'citation.bib'); }),
  button('Download CSL JSON', function () { download(formats['CSL JSON'], 'citation.json'); }),
  status, result, node('small', 'Draft from supplied metadata. Check details and punctuation before publication.'));
  return 'References';
}

function doiToCsl(message) {
  var types = { 'journal-article':'article-journal', book:'book', 'book-chapter':'chapter', 'proceedings-article':'paper-conference' };
  var type = types[message.type];
  if (!type) throw new Error('Unsupported Crossref work type');
  var title = Array.isArray(message.title) ? message.title[0] : message.title;
  var journal = Array.isArray(message['container-title']) ? message['container-title'][0] : message['container-title'];
  if (typeof title !== 'string' || !title.trim()) throw new Error('Crossref record is missing title');
  if (type !== 'book' && (typeof journal !== 'string' || !journal.trim())) throw new Error('Crossref record is missing container title');
  var csl = { type:type, title:title };
  if (journal) csl['container-title'] = journal;
  ['author','editor'].forEach(function (key) {
    if (!Array.isArray(message[key])) return;
    csl[key] = message[key].map(function (person) {
      if (!person || typeof person !== 'object') throw new Error('Invalid Crossref person');
      var name = {};
      ['given','family','suffix','non-dropping-particle','dropping-particle','ORCID'].forEach(function (field) {
        if (typeof person[field] === 'string' && person[field]) name[field] = person[field];
      });
      if (!name.given && !name.family && typeof person.name === 'string' && person.name.trim()) name.literal = person.name;
      if (!name.given && !name.family && !name.literal) throw new Error('Crossref person is missing a name');
      return name;
    });
  });
  ['volume','issue','page','publisher','publisher-place'].forEach(function (key) { if (message[key] !== undefined) csl[key] = message[key]; });
  if (message.issued && Array.isArray(message.issued['date-parts'])) csl.issued = message.issued;
  if (message.DOI) csl.DOI = message.DOI;
  return csl;
}

function doiLookup(root, spec) {
  var doi;
  try { doi = text(spec.doi, 200); } catch (error) { throw new Error('Invalid DOI'); }
  if (!/^10\.\d{4,9}\/[\x21-\x7E]+$/.test(doi)) throw new Error('Invalid DOI');
  var status = node('output');
  root.append(button('Look up on Crossref', async function (event) {
    if (!event.isTrusted || !root.isConnected || event.currentTarget.disabled) return;
    var trigger = event.currentTarget;
    trigger.disabled = true;
    status.textContent = 'Looking up DOI…';
    var controller = new AbortController();
    var lifetime = root.previewController && root.previewController.signal;
    function cancel() { controller.abort(); }
    if (lifetime) {
      if (lifetime.aborted) controller.abort();
      else lifetime.addEventListener('abort', cancel, { once:true });
    }
    var timer = setTimeout(function () { controller.abort(); }, 10000);
    try {
      var response = await fetch('https://api.crossref.org/works/' + encodeURIComponent(doi), {
        credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', signal:controller.signal
      });
      if (!response.ok) throw new Error('Crossref returned HTTP ' + response.status);
      if (!response.body || !response.body.getReader) throw new Error('Crossref response stream unavailable');
      var reader = response.body.getReader();
      var chunks = [];
      var size = 0;
      while (true) {
        var part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > 1024 * 1024) {
          await reader.cancel();
          throw new Error('Crossref response exceeds 1 MB');
        }
        chunks.push(part.value);
      }
      var bytes = new Uint8Array(size);
      var offset = 0;
      chunks.forEach(function (chunk) { bytes.set(chunk, offset); offset += chunk.byteLength; });
      var payload = JSON.parse(new TextDecoder().decode(bytes));
      var message = payload && payload.message;
      if (!message || typeof message.DOI !== 'string' || message.DOI.toLowerCase() !== doi.toLowerCase()) throw new Error('Crossref DOI did not match the request');
      if (['journal-article','book','book-chapter','proceedings-article'].indexOf(message.type) === -1) throw new Error('Unsupported Crossref work type');
      var target = document.createElement('div');
      target.previewController = root.previewController;
      await citation(target, { csl:[doiToCsl(message)] });
      if (!root.isConnected || (lifetime && lifetime.aborted)) return;
      if (controller.signal.aborted) throw new DOMException('Timed out', 'AbortError');
      root.replaceChildren.apply(root, Array.from(target.childNodes));
    } catch (error) {
      if ((lifetime && lifetime.aborted) || !root.isConnected) return;
      status.textContent = 'Crossref lookup failed: ' + (error && error.name === 'AbortError' ? 'request timed out' : error.message || 'network error') + '. You can try again.';
      trigger.disabled = false;
    } finally {
      clearTimeout(timer);
      if (lifetime) lifetime.removeEventListener('abort', cancel);
    }
  }), status);
  root.insertBefore(node('span', doi), root.firstChild);
  return 'References';
}

// Only extract plain text. Never insert parsed XML into the document.
function tei(source) {
  source = text(source,30000).replace(/^<\?xml\s+version=["']1\.0["'](?:\s+encoding=["']UTF-8["'])?\s*\?>/i,'');
  if (/<!|<\?/i.test(source)) throw new Error('Unsupported XML declaration');
  var doc = new DOMParser().parseFromString(source, 'application/xml');
  if (doc.querySelector('parsererror, p p, app app') || doc.getElementsByTagName('*').length > 500) throw new Error('Invalid TEI');
  var safe = new Set(['TEI','text','body','div','p','hi','emph','name','foreign','seg','note','app','lem','rdg','lb']);
  Array.from(doc.getElementsByTagName('*')).forEach(function (el) {
    if (!safe.has(el.tagName) || (el.namespaceURI && el.namespaceURI !== 'http://www.tei-c.org/ns/1.0')) throw Error('Unsupported TEI element');
    Array.from(el.attributes).forEach(function (attr) {
      if (!['xml:id','xml:lang','lang','n','type','wit','rend','xmlns'].includes(attr.name)) throw Error('Unsupported TEI attribute');
    });
  });
  function prose(el) {
    return Array.from(el.childNodes).map(function (child) {
      if (child.nodeType === 3) return child.textContent;
      if (child.localName === 'lb') return '\n';
      if (!['hi','emph','name','foreign','seg'].includes(child.localName) || child.getAttribute('type') === 'translation') throw Error('Unsupported nested TEI content');
      return prose(child);
    }).join('');
  }
  return Array.from(doc.querySelectorAll('p')).map(function (p) {
    var row = { original:'', notes:[] };
    var location = p.getAttribute('xml:id') || p.getAttribute('n');
    if (location) row.location = location;
    Array.from(p.childNodes).forEach(function (item) {
      if (item.nodeType === 3) row.original += item.textContent;
      else if (item.localName === 'note') row.notes.push(item.textContent);
      else if (item.localName === 'app') {
        var lemma = item.querySelector('lem');
        if (!lemma) throw new Error('Apparatus requires a lemma');
        row.original += lemma.textContent;
        item.querySelectorAll('rdg').forEach(function (reading) {
          var witness = reading.getAttribute('wit') || 'variant';
          row.notes.push(lemma.textContent + ' → ' + reading.textContent + ' (' + witness + ')');
        });
      } else if (item.localName === 'seg' && item.getAttribute('type') === 'translation') {
        var language = item.getAttribute('xml:lang') || item.getAttribute('lang') || '';
        row.translations = row.translations || [];
        row.translations.push({ language:language, text:item.textContent });
        if (row.translation === undefined) row.translation = item.textContent;
      }
      else if (['hi','emph','name','foreign','seg','lb'].includes(item.localName)) row.original += item.localName === 'lb' ? '\n' : prose(item);
      else throw new Error('Unsupported TEI element');
    });
    return row;
  });
}

export function render(root, spec) {
  if (spec.kind === 'citation') return citation(root, spec);
  var rows = spec.tei === undefined ? spec.rows : tei(spec.tei);
  if (!Array.isArray(rows) || !rows.length || rows.length > 80) throw new Error('Invalid excerpts');
  var translations = [];
  rows.forEach(function (item) {
    var row = node('div');
    row.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:10px;overflow-wrap:anywhere';
    var original = node('p', text(item.original, 3000));
    if (item.location) original.appendChild(node('small', ' (' + text(item.location, 200) + ')'));
    row.appendChild(original);
    var versions = Array.isArray(item.translations) ? item.translations : item.translation !== undefined ? [{ text:item.translation }] : [];
    versions.forEach(function (version) {
      var translation = node('p', (version.language ? '[' + text(version.language, 50) + '] ' : '') + text(version.text, 3000));
      translations.push(translation);
      row.appendChild(translation);
    });
    root.appendChild(row);
    if (item.notes !== undefined && (!Array.isArray(item.notes) || item.notes.length > 30)) throw new Error('Invalid notes');
    if (item.notes && item.notes.length) {
      var details = node('details');
      details.appendChild(node('summary', 'Notes and variants (' + item.notes.length + ')'));
      item.notes.forEach(function (note) { details.appendChild(node('p', text(note, 1000))); });
      root.appendChild(details);
    }
  });
  if (translations.length) {
    var toggle = button('Hide translations', function () {
      translations.forEach(function (p) { p.hidden = !p.hidden; });
      toggle.textContent = translations[0].hidden ? 'Show translations' : 'Hide translations';
    });
    root.prepend(toggle);
  }
  return 'Text comparison';
}
