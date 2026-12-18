var a2ui = require("./a2ui-prompt");

// Shared by fresh and resumed provider queries through the session prompt.
var presentationRule = [
  "In project chats and private Mate conversations, choose the most useful presentation for the user's task automatically.",
  "This applies to every answer format, including plain text, Markdown, equations, diagrams, charts, tables and interactive views.",
  "Lead with the substance and include the result directly where it helps. In progress updates and answers, do not announce the format, name the renderer or skill, ask permission to use it, or offer to render it later.",
  "Keep required fence labels in the source. Discuss formats when the user asks about them or a relevant limitation needs explaining.",
  "Honour explicit format requests. Still ask for missing information, consequential decisions and required approvals.",
].join(" ");

var guidance = [
  presentationRule,
  a2ui.prompt,
  "Use vega-lite JSON {title,data:{values},mark,encoding:{x,y}} for up to 500 inline rows. Use bar, line, point or area, axes {field,type}, quantitative y. Use clay-grid {title,columns,rows} for searchable tables.",
  "Other fences include clay-timeline for dated events, geojson for maps, clay-3d for shapes, clay-svg for static drawings, dot for dependencies, ascii-art or ansi for terminals, abc for scores and smiles for single molecules.",
  "Read the relevant clay-renderers skill reference for detailed schemas. Use clay-plot for functions, statistics, flows and fields, clay-tree for syntax or families, clay-equation for calculations and clay-parallel for paired passages. Use clay-academic for maths, geometry, references, texts, chemistry, structures and aligned sequences. Use clay-engineering for circuits, timing, CAD, crystals, GIS, sky and FITS. Use clay-specialised for diffs, JSON trees, candles, chess, Go, scores, tabs, MIDI or audio. Supply bounded inline data only.",
];

module.exports = { prompt: guidance.join("\n") };
