---
name: clay-a2ui
description: Reference for the Clay interactive answer schema, supported components, local functions and linked previews. Basic interactive answers can use the example in the session instructions directly.
---

# Interactive exploration in an answer

Choose the presentation automatically and put the result directly in the answer. As with any answer format, skip announcements, format offers and requests for permission to render. Keep renderer names in fence labels unless the user asks about the format or a limitation matters. Preserve required questions and approvals.

This is available in project chats and private Mate conversations, including floating Mate chat and the full workspace. Use this when the user benefits from trying different options in the answer itself. Examples include exploring wording and intent, comparing technical approaches, adjusting a budget, or inspecting a plan from different priorities. These examples are not templates or topic restrictions. Choose the layout, controls and dimensions that actually help this answer.

Treat meaningful exploration as a positive trigger, not an optional decoration. Before answering, ask whether changing a choice, priority, assumption, perspective or input would usefully change the displayed result or explanation. When it would, default to a compact interactive view in this answer. Infer the useful dimensions from the task, including implicit tradeoffs; do not rely on keywords or wait for the user to request a UI. Do not stop at offering to make an interactive version. Prefer a small working exploration over a long list of variants.

Use prose when the available catalog or supplied data cannot represent the answer honestly. Never fabricate facts to fill options or add controls that change nothing meaningful. Do not impose a frequency quota. A static table or short explanation is preferable when interaction adds no value. Respect requests for plain text. Give a useful result immediately; never hide the whole answer behind choices. Keep controls compact and use the user's language. Avoid creating an entire application for a small decision.

Emit one complete `clay-a2ui` fenced JSON object in the assistant answer. No tool call, installation or separate file is needed. Put a concise conclusion in surrounding prose too. Clay renders supported assistant response blocks after the answer completes and when history is reopened. Other clients can read the prose and source.

## Contract

The envelope requires `title` (up to 120 characters), `summary` (a readable default answer, up to 2,000 characters), and `messages`. Messages contains exactly one official A2UI 1.0 `createSurface` message. Use catalog ID `https://clay.studio/a2ui/exploration/v1`; it is an identifier, never fetched. Supply `surfaceId`, `catalogId`, `dataModel`, `components`. Use a component named `root` as the tree root. IDs use letters, numbers, hyphens or underscores.

The response is limited to 100,000 characters, 100 components, 200 entries per array, 16,000 characters per string and 12 levels of component nesting. Components form a tree: each child ID is used once, all children exist, no unreferenced components. Layout children are fixed arrays of IDs; dynamic templates are not supported. Do not supply themes, HTML, scripts, CSS, images, external URLs, events or arbitrary functions.

Use literals or `{"@path":"/absolute/data/path"}` for dynamic values. Data paths use letters, digits, underscores or hyphens per segment. Initialize every input in `dataModel`; ChoicePicker values are arrays, so use `/selection/0` when reading its single selected item. Function calls use `{"@call":"lookup","args":{...}}`. Nested calls and bound arguments are supported; never use JavaScript expressions or string interpolation.

### Optional chart or table

An optional top-level `view` can bind one or more previews below the controls. Use `{"language":"clay-grid","path":"/choice","cases":[{"value":"pilot","spec":{"title":"Pilot","columns":["Teams"],"rows":[[1]]}},{"value":"all","spec":{"title":"All teams","columns":["Teams"],"rows":[[5]]}}]}` alongside title, summary and messages. Use an existing top-level data path bound to a mutually exclusive ChoicePicker (the array path itself), CheckBox or discrete Slider. Supply a distinct exact scalar case for every choice including the default, up to 20 cases. Use one language throughout. For `vega-lite` supply a complete supported chart spec per case. Data must be supplied in the response. Free text and code cannot be bound.

### Components

- **Text**: `text`, optional `variant` (`body` or `caption`). Plain readable text; do not depend on Markdown rendering.
- **Column**, **Row**: `children` (IDs), optional `align` (`start`, `center`, `end`, `stretch`), `justify` (`start`, `center`, `end`, `spaceBetween`, `spaceAround`, `spaceEvenly`, `stretch`). Rows wrap on narrow screens.
- **List**: fixed `children`, optional `direction` (`vertical`, `horizontal`) and `align`.
- **Card**: one `child` ID. Use sparingly for meaningful grouping.
- **Tabs**: `tabs:[{"title":"Details","child":"details"},...]`. Make each tab useful.
- **Divider**: optional `axis` (`horizontal`, `vertical`).
- **ChoicePicker**: `label`, `options:[{"label":"...","value":"..."}]`, bound `value` array, `variant` (`mutuallyExclusive` or `multipleSelection`), `displayStyle` (`chips` or `checkbox`), optional `filterable`.
- **Slider**: `label`, finite increasing `min` and `max`, bound numerical `value`, optional `steps` (number of divisions, integer at least 1).
- **CheckBox**: `label`, bound boolean `value`.
- **TextField**: `label`, bound string `value`, optional `placeholder`, `variant` (`shortText`, `longText`, `number`, `obscured`). Do not request secrets. Text remains local.

`weight` is optional for direct children of Row or Column. No buttons or network actions are supported in this catalog. Tabs and input controls work locally without buttons.

### Local functions

- `lookup({table, keys, fallback?})`: join scalar keys with `|` and return that own property from the supplied table. Use bound keys for coordinated text, explanations and values. Author every offered combination, or provide a meaningful fallback. Results may be text or numbers.
- `choose({condition, yes, no})`: choose by a boolean.
- `calculate({operation, values})`: `add`, `subtract`, `multiply`, `divide`, `min`, `max` over 1–30 finite numbers. Avoid zero divisors. This evaluates data, not code.
- `join({values, separator?})`: concatenate up to 30 scalar values, optionally separated.
- `number({value, digits?, currency?})`: format a finite number with 0–6 decimal places (default at most 2), optional three-letter currency code. Formatting uses English number conventions.

Function arguments can include nested calls, paths or literals. No other functions are available, including A2UI's remote fallback functions. Unsupported content produces a readable fallback instead of partial silent output.

## Example: explore a decision

```clay-a2ui
{"title":"Choose a rollout approach","summary":"A pilot limits initial exposure and gives useful feedback before a wider rollout.","messages":[{"version":"1.0","createSurface":{"surfaceId":"rollout","catalogId":"https://clay.studio/a2ui/exploration/v1","dataModel":{"choice":["pilot"],"answers":{"pilot":"Start with one team. Review feedback before expanding.","all":"Release to everyone together. Prepare support and rollback before launch."},"tradeoffs":{"pilot":"Lower initial exposure, but a longer rollout.","all":"Faster reach, but more people encounter any early problems."}},"components":[{"id":"root","component":"Column","children":["choice","answer","tabs"]},{"id":"choice","component":"ChoicePicker","label":"Approach","displayStyle":"chips","variant":"mutuallyExclusive","options":[{"label":"Pilot","value":"pilot"},{"label":"Everyone","value":"all"}],"value":{"@path":"/choice"}},{"id":"answer","component":"Text","text":{"@call":"lookup","args":{"table":{"@path":"/answers"},"keys":[{"@path":"/choice/0"}]}}},{"id":"tabs","component":"Tabs","tabs":[{"title":"Tradeoff","child":"tradeoff"},{"title":"Before deciding","child":"check"}]},{"id":"tradeoff","component":"Text","text":{"@call":"lookup","args":{"table":{"@path":"/tradeoffs"},"keys":[{"@path":"/choice/0"}]}}},{"id":"check","component":"Text","text":"Consider reversibility, support capacity and how representative the pilot team is."}]}}]}
```

## Truthful boundaries

All alternatives and calculations use the data you supply. Never imply that a selection generated a fresh answer, fetched live facts, or ran a model. Label fictional examples and assumptions. Do not invent user circumstances to fill variants.

Selections are temporary, are not returned to the agent and reset on reopening. The response source stays in normal conversation history. If the user wants you to act on a choice, they must tell you in conversation; these controls are not consent, permission, or a structured answer to a pending question. Canonical Clay can author these responses like other agents, but cannot inspect or manipulate the viewer's temporary selections through product tools. Unknown functions, components and catalogs are refused. The renderer has no network or host control access.

Check the full slider range against every bound field. For CAD dimensions (1–1000 mm) and candle periods, use an integer minimum and an integer increment (max minus min divided by steps). For clay-specialised use complete cases or bind the integer moving average period in candles with {"parameter":"n"} between 1 and the row count. Bound languages are vega-lite, dot, clay-grid, clay-timeline, geojson, clay-3d, clay-plot, clay-tree, clay-equation, clay-parallel, clay-academic, clay-engineering and clay-specialised. Keep DOI lookups standalone. Numeric bindings support clay-academic math expression variables and geometry radius via {"parameter":"r"}. For clay-engineering use complete cases or bind integer CAD dimensions via {"parameter":"width"} in parts[].size (1–1000 mm). For dot use a spec such as `{"source":"digraph Build { Test -> Ship; }"}` with the same limited syntax as a standalone dependency diagram. For several previews use language clay-group and each case spec {"views":[{"language":"clay-grid","spec":{"title":"Result","columns":["Total"],"rows":[[2]]}}]} with one to three views. Groups cannot nest. See clay-renderers for individual schemas.

A numeric Slider may instead vary one named parameter in a clay-plot function or clay-equation expression. Use a top-level view with parameter and spec in place of cases. Bind a top-level numeric path, keep bounds within ±1000000 and use a simple letter such as a. Reserve x for the function axis. Example for a Slider bound to /a, initially 2, from -5 to 5:

    {"path":"/a","parameter":"a","language":"clay-group","spec":{"views":[{"language":"clay-plot","spec":{"title":"Curve","kind":"function","expression":"a*x^2","min":-2,"max":2}},{"language":"clay-equation","spec":{"expression":"a*3^2"}}]}}

For up to eight independent numeric controls, replace path and parameter with "inputs":[{"path":"/a","parameter":"a"},{"path":"/b","parameter":"b"}]. Each variable must appear in a formula such as a*x^2+b or a supported numeric slot. Use distinct numeric paths and names. Only previews affected by the input change are rebuilt.

For numeric controls outside formulas, use `{"parameter":"n"}` in a clay-grid cell, a vega-lite inline data cell or a clay-3d position or size coordinate. Supply a matching numeric control. A group may include independent views. Arbitrary paths, remote data and nested groups are unavailable.


For tab selection, replace path with `"tabs":"details"` where details is the Tabs component ID. Provide one case for each zero-based tab index, starting with 0. Example:

    {"language":"clay-grid","tabs":"details","cases":[{"value":0,"spec":{"title":"Pilot","columns":["Teams"],"rows":[[1]]}},{"value":1,"spec":{"title":"All","columns":["Teams"],"rows":[[5]]}}]}

A TextField with variant number can replace a Slider in either numeric binding. Use a string default such as "3" and a single top-level path. Only finite numbers up to 32 characters within ±1000000 are passed to previews. Empty or invalid input clears the preview until corrected. For cases use both booleans for a CheckBox, every option for a mutually exclusive ChoicePicker or every step including endpoints for a discrete Slider. Do not omit the initial selection or use multiple controls for one bound path.

### Select a preview item to change a choice

For a mutually exclusive ChoicePicker with a path and complete cases, optionally add "selectFrom":0 to view. This zero-based position identifies the stable source in each case's clay-group views array. Use identical source data in every case, one original grid row, 3D object, CAD part, candle row, timeline event (input order), parallel passage pair, GeoJSON FeatureCollection feature, or Vega-Lite bar or point per case in case order. Use distinct chart x values. Clicking or pressing Enter or Space on an item selects the corresponding case locally. For example, use two sites on a map in the first position, with a different site's grid in the second position in each case. Do not combine selectFrom with tabs, numeric bindings or network actions. Only a local case index travels back to the control. Selections cannot grant approval, send messages or persist.
