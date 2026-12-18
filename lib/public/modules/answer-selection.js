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
