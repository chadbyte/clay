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
  "For numerical comparisons or trends, use a vega-lite JSON fence when useful. Supply title, data.values (1–500 inline records), mark (bar, line, point or area), encoding.x and encoding.y each with field and type. Use quantitative y and nominal, ordinal or quantitative x. No other options, URLs or expressions. Summarise findings in prose.",
  "For sortable comparisons use a clay-grid fence with JSON {title,columns,rows}. Supply 1–24 distinct column names and up to 1000 arrays of scalar cells in matching order.",
  "For original static drawings use a clay-svg fence with an svg root, viewBox, title, basic shapes, paths, groups and text. Use direct fill/stroke colours and currentColor. No comments, style, scripts, images, IDs, URLs or references.",
  "Use clay-timeline JSON {title,events:[{label,start,end}]} for up to 100 events with YYYY-MM-DD dates. Omit end for milestones.",
  "For dependencies use a dot fence e.g. digraph Build { A -> \"Unit tests\" -> Release; }. Only simple directed chains, no attributes or subgraphs. Limit 100 nodes and 150 edges.",
  "Use ascii-art for fixed-width drawings or ansi with literal \\\\x1b[32m and \\\\x1b[0m for coloured output. Only SGR formatting is supported.",
  "Use geojson fences with GeoJSON Point, LineString, Polygon or Multi variants, Feature or FeatureCollection. Up to 200 features and 5000 longitude/latitude pairs. Supply properties.name and optional numeric properties.value for polygon shading.",
  "Use clay-3d JSON {title,objects:[{type,position,size,rotation,color}]} for up to 24 box, cylinder or sphere shapes. Optional XYZ arrays give position, positive full dimensions and rotation in radians. Use #rrggbb colours. No executable code.",
  "For sheet music use an abc fence with a single tune: X:1, T:title, M:4/4, L:1/4, K:C each on its own line then notes such as C D E F | G A B c |]. Up to 400 notes, no directives or lyrics.",
  "Use a smiles fence with one connected SMILES string for a 2D molecule (up to 160 characters, 64 atoms and 16 digits). No reactions, captions or disconnected components.",
];

module.exports = { prompt: guidance.join("\n") };
