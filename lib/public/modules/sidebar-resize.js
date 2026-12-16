// Keep the drag on the handle even when the pointer crosses a pane iframe.
export function bindSidebarResize(handle, column, update, commit) {
  var pointer = null, startX, lastX, startWidth, cursor, selection, transition;

  function move(event) {
    if (event.pointerId !== pointer || event.clientX === lastX) return;
    lastX = event.clientX;
    var width = Math.max(192, Math.min(320, startWidth + event.clientX - startX));
    column.style.width = width + "px";
    update();
  }

  function finish(event) {
    if (pointer === null || (event.type !== "blur" && event.pointerId !== pointer)) return;
    if (event.type === "pointerup") move(event);
    var id = pointer;
    pointer = null;
    if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
    window.removeEventListener("blur", finish);
    handle.classList.remove("dragging");
    document.body.style.cursor = cursor;
    document.body.style.userSelect = selection;
    column.style.transition = transition;
    if (lastX !== startX) commit();
  }

  handle.addEventListener("pointerdown", function (event) {
    if (pointer !== null || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    pointer = event.pointerId;
    startX = lastX = event.clientX;
    startWidth = column.getBoundingClientRect().width;
    cursor = document.body.style.cursor;
    selection = document.body.style.userSelect;
    transition = column.style.transition;
    column.style.transition = "none";
    handle.classList.add("dragging");
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("blur", finish);
  });
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", finish);
  handle.addEventListener("pointercancel", finish);
  handle.addEventListener("lostpointercapture", finish);
}
