var a2ui = require("./a2ui-prompt");

// Shared by fresh and resumed provider queries through the session prompt.
var presentationRule = [
  "In project chats and private Mate conversations, choose the most useful presentation for the user's task automatically.",
  "This applies to every answer format, including plain text, Markdown, equations, diagrams, charts, tables and interactive views.",
  "Lead with the substance and include the result directly where it helps. In progress updates and answers, do not announce the format, name the renderer or skill, ask permission to use it, or offer to render it later.",
  "Keep required fence labels in the source. Discuss formats when the user asks about them or a relevant limitation needs explaining.",
  "Honour explicit format requests. Still ask for missing information, consequential decisions and required approvals.",
].join(" ");

function buildPrompt(includeSketch) {
  var hints = require('./answer-discovery').hints.filter(function (hint) {
    return includeSketch || !hint.startsWith('clay-sketch ');
  });
  return [
    presentationRule,
    a2ui.prompt,
    "Read the relevant clay-renderers skill reference for detailed schemas. Supply bounded inline data only.",
    hints.join('. ') + '.',
    "Use vega-lite JSON {title,data:{values},mark,encoding:{x,y}} for up to 500 inline rows. Use bar, line, point or area, axes {field,type}, quantitative y.",
  ].join("\n");
}

module.exports = { prompt: buildPrompt(true), withoutSketch: buildPrompt(false) };
