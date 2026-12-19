import { languages, hostLimits } from './answer-registry/catalog.js';

// Mermaid serialises its own requests. Bound outstanding calls even when
// the vendor promise never settles, and never apply an expired result.
var pending = 0;
export async function draw(pre, source, id, current, expand) {
  var limits = languages.get('mermaid').constraints;
  if (pending >= hostLimits.queued) throw Error('Diagram queue full');
  var deadline = performance.now() + limits.milliseconds;
  var timer;
  pending++;
  function cleanup() { document.getElementById('d' + id)?.remove(); }
  try {
    var work = Promise.resolve().then(function () {
      if (current()) return mermaid.render(id, source.trim());
    }).finally(function () { pending--; cleanup(); });
    var timeout = new Promise(function (_, reject) {
      timer = setTimeout(function () { reject(Error('Diagram timed out')); }, limits.milliseconds);
    });
    var result = await Promise.race([work, timeout]);
    if (!current()) return;
    if (performance.now() > deadline || typeof result?.svg !== 'string' ||
        result.svg.length > limits.svgCharacters) throw Error('Invalid diagram');
    var container = document.createElement('div');
    container.className = 'mermaid-diagram';
    // Inspect the library output while inert, before any node can load assets.
    var template = document.createElement('template');
    template.innerHTML = result.svg;
    var svg = template.content.firstElementChild;
    if (template.content.childElementCount !== 1 || svg?.localName !== 'svg' ||
        svg.getElementsByTagName('*').length >= limits.elements ||
        svg.querySelector('script,iframe,object,embed,img,image,audio,video,link,meta,base,form,animate,set')) {
      throw Error('Invalid diagram');
    }
    for (var element of template.content.querySelectorAll('*')) {
      for (var attr of element.attributes) {
        if (/^on/i.test(attr.name) || /^(?:src|srcset|srcdoc)$/i.test(attr.name) ||
            (/^(?:xlink:)?href$/i.test(attr.name) && !attr.value.startsWith('#'))) throw Error('Unsupported diagram reference');
      }
    }
    container.appendChild(svg);
    container.tabIndex = 0;
    container.setAttribute('role', 'button');
    container.setAttribute('aria-haspopup', 'dialog');
    container.setAttribute('aria-label', 'Expand diagram');
    container.setAttribute('aria-description', source);
    container.addEventListener('keydown', function (event) {
      if (event.target !== container || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      if (!event.repeat) container.click();
    });
    container.addEventListener('click', function () { expand(container.innerHTML, container); });
    pre.replaceWith(container);
  } catch (error) {
    if (!current()) return;
    pre.classList.add('mermaid-error');
    var hint = document.createElement('div');
    hint.className = 'mermaid-error-hint';
    hint.textContent = 'Diagram render failed';
    pre.after(hint);
  } finally {
    clearTimeout(timer);
    cleanup();
  }
}
