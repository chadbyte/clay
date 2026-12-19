var example = {
  title: "Travel time", summary: "The train takes 30 minutes.",
  messages: [{ version: "1.0", createSurface: {
    surfaceId: "travel", catalogId: "https://clay.studio/a2ui/exploration/v1",
    dataModel: { train: true },
    components: [
      { id: "root", component: "Column", children: ["mode", "time"] },
      { id: "mode", component: "CheckBox", label: "Take the train", value: { "@path": "/train" } },
      { id: "time", component: "Text", text: { "@call": "choose", args: {
        condition: { "@path": "/train" }, yes: "Train · 30 min", no: "Bus · 45 min",
      } } },
    ],
  } }],
};

var prompt = "Make clay-a2ui the default response format for meaningful option exploration. Before answering, assess whether changing a choice, priority, assumption, perspective or input would usefully change the displayed result or explanation. If so, use one compact interactive view with a useful initial result in this answer; do not merely offer to create it or wait for the user to request a UI. Infer useful exploration dimensions from the task, including implicit tradeoffs, rather than matching keywords. Prefer a small working exploration over a long list of variants. Use prose or a static table when controls add no meaningful exploration, the user requests plain text, or the available catalog/data cannot represent the answer honestly. Do not fabricate facts, invent controls with no effect or use a frequency quota. You choose the supported layout, controls and useful exploration dimensions; do not restrict this to reply coaching or a fixed template. Write one complete clay-a2ui JSON fence directly using the inline example below. The bundled clay-a2ui skill is an optional reference for additional components and bindings. Include a useful default result and a concise readable summary. Local controls explore the supplied response only: they never send a message, authorize work, fetch data or call a model. Do not use exploration controls in place of an approval or a question that requires a recorded user answer. UI choices are temporary and are not returned to you; ask the user to tell you their choice if needed. Respect requests for plain text. Do not install packages, create files or open a separate demo merely to show an interactive answer.";
prompt += "\nExample with illustrative data, adapt the layout and use only supported facts: " + JSON.stringify(example);
prompt += "\nUse optional clay-a2ui view cases for tabs or choices, clay-group to update up to three previews together, or sliders and numeric fields to recalculate a function and expression. See the clay-a2ui binding examples.";
module.exports = { prompt: prompt };
