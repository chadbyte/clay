// Renderer positions refer to the original supplied data, even after sorting.
export function selectable(root, element, index, label) {
  if (!root.selectItem) return;
  element.setAttribute('role', 'button');
  element.setAttribute('tabindex', '0');
  element.setAttribute('aria-label', 'Select ' + label);
  element.setAttribute('aria-pressed', String(root.selectItem.selected === index));
  element.dataset.answerIndex = String(index);
  function activate(event) {
    if (!event.isTrusted || !root.isConnected || root.previewController?.signal.aborted) return;
    event.preventDefault();
    event.stopPropagation();
    root.selectItem(index);
  }
  element.addEventListener('click', activate);
  element.addEventListener('keydown', function (event) {
    if (!event.repeat && (event.key === 'Enter' || event.key === ' ')) activate(event);
  });
  return activate;
}

// Prepare names once in supplied order, before sorting or filtering. Unlinked
// views do not read labels or allocate frequency and collision collections.
export function uniqueSelectionLabels(root, items, read, kind, details) {
  if (!root.selectItem) return [];
  function normalise(value) {
    return String(value).trim().replace(/\s+/g, ' ');
  }
  var names = items.map(function (item) { return normalise(read(item)); });
  var counts = new Map();
  names.forEach(function (name) { counts.set(name, (counts.get(name) || 0) + 1); });
  var labels = names.map(function (name, index) {
    if (counts.get(name) === 1) return name;
    var extra = details ? ', ' + details(items[index]) : '';
    return normalise(name + ', ' + kind + ' ' + (index + 1) + extra);
  });
  // Literal labels may imitate generated suffixes. Reserve them before adding
  // further suffixes so every final accessible name is distinct.
  var reserved = new Set(labels);
  var used = new Set();
  return labels.map(function (label, index) {
    var candidate = label;
    while (used.has(candidate)) {
      candidate += ', ' + kind + ' ' + (index + 1);
      while (reserved.has(candidate)) candidate += ', ' + kind + ' ' + (index + 1);
    }
    used.add(candidate);
    return candidate;
  });
}
