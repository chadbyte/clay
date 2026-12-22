// The server owns the deadline and settles the question across all clients.
export function showAgentChoice(container, choice) {
  var note = document.createElement("div");
  note.className = "ask-user-agent-choice";
  container.appendChild(note);
  function tick() {
    if (container.classList.contains("answered")) return;
    var seconds = Math.ceil((choice.deadline - Date.now()) / 1000);
    note.textContent = seconds > 0 ? "Agent’s choice in " + seconds + "s · Submit to override" : "Waiting for the result…";
    if (seconds > 0) setTimeout(tick, 250);
  }
  tick();
}

export function settleAgentChoice(container, byAgent, answers) {
  var note = container.querySelector(".ask-user-agent-choice");
  if (!note) return;
  note.textContent = byAgent ? "Agent’s choice · YOLO" : Object.keys(answers || {}).length ? "Answered manually" : "Cancelled";
  container.querySelectorAll(".ask-user-option").forEach(function (option) { option.classList.remove("selected"); });
  container.querySelectorAll(".ask-user-other input").forEach(function (input) { input.value = ""; input.disabled = true; });
}
