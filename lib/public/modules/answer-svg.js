var namespace = 'http://www.w3.org/2000/svg';
var tags = new Set('svg title desc g rect circle ellipse line polyline polygon path text tspan'.split(' '));
var attributes = new Set(('viewBox x y x1 x2 y1 y2 cx cy r rx ry width height d points dx dy transform ' +
  'fill stroke stroke-width stroke-linejoin stroke-linecap stroke-dasharray stroke-opacity fill-opacity ' +
  'opacity fill-rule text-anchor dominant-baseline font-size font-weight').split(' '));
function reject() { throw new Error('Unsupported drawing'); }

export function render(root, source) {
  if (/<!|<\?/.test(source)) reject();
  var doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  var original = doc.documentElement;
  if (original.nodeName !== 'svg' || doc.querySelector('parsererror')) reject();
  var box = (original.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  if (box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0 ||
      box[2] / box[3] < 0.1 || box[2] / box[3] > 20) reject();
  var remaining = 1200;
  function copy(element, depth) {
    if (--remaining < 0 || depth > 24 || !tags.has(element.nodeName) ||
        (depth && element.nodeName === 'svg') || (element.namespaceURI && element.namespaceURI !== namespace)) reject();
    var result = document.createElementNS(namespace, element.nodeName);
    for (var attr of element.attributes) {
      if (!depth && attr.name === 'xmlns' && attr.value === namespace) continue;
      if (!attributes.has(attr.name)) reject();
      if (attr.name === 'fill' || attr.name === 'stroke') {
        if (!/^(?:#[a-f0-9]{3,8}|[a-z]+|(?:rgb|hsl)a?\([0-9.,% /+-]+\))$/i.test(attr.value) || !CSS.supports('color', attr.value) && attr.value !== 'none') reject();
      } else if (!/^[a-z0-9.,% ()+\s-]+$/i.test(attr.value) || /url\s*\(/i.test(attr.value)) reject();
      result.setAttribute(attr.name, attr.value);
    }
    for (var child of element.childNodes) {
      if (child.nodeType === 3) result.appendChild(document.createTextNode(child.data));
      else if (child.nodeType === 1) result.appendChild(copy(child, depth + 1));
      else reject();
    }
    return result;
  }
  var svg = copy(original, 0);
  var title = svg.querySelector('title')?.textContent.trim().slice(0, 120) || 'Drawing';
  svg.removeAttribute('height');
  svg.setAttribute('width', '100%');
  svg.style.maxHeight = '75vh';
  if (!svg.hasAttribute('fill')) svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', title);
  root.appendChild(svg);
  return title;
}
