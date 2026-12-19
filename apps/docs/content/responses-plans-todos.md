# Responses, plans, and task progress

A response combines the agent's explanation with its work: tool activity, plans, questions, and progress. Start with the summary, then open the details relevant to your task.

## Review a response

1. Read the outcome stated by the agent.
2. Expand relevant tool activity for the action or command.
3. Check actual output, failures, and exit results.
4. Inspect changed files or the external destination where appropriate.
5. Compare the result with your requested acceptance criteria.

For example, “I will run the tests” is a plan. A completed command with a successful exit is test evidence. A passing narrow check may still leave browser behavior unverified.

Tool cards can be collapsed to keep the transcript readable. Expand a command card to see its output or understand a failure.

[![Expanded Bash activity showing npm test and the sample application's test output.](/images/manual/tool-output.webp)](/images/manual/tool-output.webp)

*Opening the command card reveals what ran and its output. Here the sample tests check creating a note and rejecting an empty title.*

## Read equations in a response

Clay Studio displays equations in agent replies. For example, `$E = mc^2$` and `\(E = mc^2\)` appear within a sentence. For a formula on its own line, ask the agent to use `$$...$$` or `\[...\]`. Scroll sideways within a wide equation to see the rest.

While the agent is writing, you may see the original TeX until the closing delimiter arrives. Shell variables such as `$API_KEY` and `${HOME}` leave the following Markdown intact. Use a code span or code block to keep TeX source visible. If a formula stays as text, the notation may be unsupported or the local maths files may have failed to load. Reload the conversation to try again. Clay loads the maths and Mermaid diagram libraries from your Clay server when an answer needs them.

## How the agent presents an answer

Describe what you want to understand. The agent is instructed to choose a useful format and include it directly, without asking you to pick a renderer. For example, a question about a trend can include a chart alongside the conclusion. You can request plain text or a particular format. The agent may still need your input or approval for the task itself.

## Explore options inside an answer

When changing alternatives, priorities or assumptions would usefully change a result or explanation, agents are instructed to favour an interactive exploration in the answer. The choice still depends on the agent and the information available. For example, a rollout comparison might let you switch between a pilot and an all-at-once release, with the recommendation and tradeoffs changing together. Simple answers still work well as ordinary text.

Read the summary, then try the available choices, tabs or sliders directly within the answer. For a continuous slider, use Home or End to reach the exact lower or upper limit. To change a stepped slider by keyboard, use the arrow keys to move between distinct values. Sliders that share a value show the same reading. If two choices look alike, use their option numbers to tell them apart. Tabs and controls with matching names also have numbers. A calculation can combine several values before rounding the result. Separate calculations can each round their own result. Each answer can use a different layout suited to the question. Longer explanations can preserve separate lines for steps or daily plans. The controls use information already supplied in that answer; changing them does not send a message, call a model or fetch updated facts. The status beneath the exploration describes its loading or availability; **Response source** opens the supplied data. To continue with a particular choice, tell the agent in the composer. Selecting an option does not approve an action or answer a pending question card.

The response stays in conversation history. Your exploratory selections are temporary and reset to the original defaults when you reopen it. **Response source** reveals the underlying response data. If the interactive view cannot load, the summary and source remain available. If your sign-in has expired, sign in again and reload the conversation before retrying the view. You can also ask the agent to explain the alternatives in plain text.

While the agent is writing an interactive answer, **Preparing interactive view…** appears in place of its unfinished source. The surrounding explanation continues to appear normally. When the answer finishes, the controls load. If the response ends with incomplete interactive data, the view shows an unavailable notice and keeps the source collapsed under **Response source**.

## Explore charts and data

Ask for a chart to compare values or see a trend. Supply numbers as numbers, without quotation marks. Keep category labels to 100 characters or fewer. Axis titles can include up to 120 characters, including units. Very small values on axes and colour scales may appear in scientific notation. Give different categories names that stay distinct when spaces are trimmed or collapsed. Open **Chart data** below a line or area chart to read each pair of values. The table stays open when you adjust a linked parameter. Clay Studio supports bar, line, area and point charts using data included in the answer. **Expand** gives you a larger view. Select **Full screen** to fill the Clay window. **Close** returns to the same preview with your changes intact. On the main workspace, **Open in workbench** opens a separate copy where available. **Reset** restores the original preview. **Response source** shows the supplied data. Use **Copy source** for the clipboard or **Download source** to save a file. Check the data before relying on a conclusion.

Quoted interactive examples, including Mermaid diagrams and sketches, stay as code. To enlarge a Mermaid diagram, focus it and press **Enter** or **Space**. Use **Tab** to move between **Download PNG** and **Close**. Press **Escape** to return. Ask for the example outside the quotation to try it.

If a preview is too large, takes too long or uses an unsupported format version, you can still read the source. Ask for fewer rows or a smaller example. Clay tries the first six shared previews in the order they appear in an answer. Each can contain up to 100,000 characters. Individual formats can have lower limits. Clay prepares graphs and charts in browser workers. If a worker is unavailable or takes longer than ten seconds, Clay keeps the original source visible. Closing a conversation cancels pending calculations.

If a preview grows too large while you explore it, Clay replaces it with the original source. Choose **Reset** to try the original view again, or ask for a simpler chart with inline values and two axes. Remote datasets and custom chart expressions are unsupported.

For a flowchart or sequence diagram, ask for a self-contained diagram without external links or images. If it cannot be displayed, the diagram source stays in the conversation.

For a longer comparison, ask for a searchable table. Give every column a distinct heading and supply one cell per column in each row. If a heading matches an action such as **Reset**, screen readers announce the heading button as **Sort by Reset**. Use **Filter rows** to search visible columns, select a heading to sort, or use **Columns** to hide fields. Expand a long cell to read its full text. Screen readers include its row and column to distinguish cells that begin alike. It stays open on the same row when you sort or filter the table. In ascending order, numbers and numeric text sort together before other values. For long identifiers, supply the digits as quoted text to preserve their exact order. For example, `"-5"` sorts between `-10` and `-2`.

**Download CSV** includes all matching rows across pages in the current order and only the visible columns. Formula-like text gets a leading apostrophe for spreadsheet safety. Changes reset when you reopen the answer.

Ask for a labelled drawing to illustrate a concept. Clay Studio displays simple static SVG shapes and text. Scripts, embedded pages, external images, animations and linked resources are excluded. Ordinary SVG code examples stay readable as code.

Try asking “Show me how changing the coefficients in y = ax² + b affects the curve and the value at a point.” Move a coefficient slider to update the graph and calculation together. The equation shows the full calculated number, so a small change beside a large value stays visible when the calculation preserves it. You can reach both ends of a slider, including fractional limits. Sliders that control the same value need matching limits and stops. If a starting value falls between slider steps, the displayed value and calculations use the same slider stop. When a slider step lands on zero, the calculation uses zero. A calculation that divides by that value becomes unavailable. Change just the input point and the curve stays in place. An answer can link up to eight sliders or number fields to as many as three previews. If you clear a linked number field, enter a number whose digits would change when Clay reads it or enter a value outside −1,000,000 to 1,000,000, the previews disappear until you enter a valid number. Switch tabs or select a choice to compare examples supplied in the answer.

Controls work with data in the reply. Resetting a preview uses the current selection. Reopening the conversation restores the original values.

For a function plot, choose a continuous interval. Clay may show the source when rounding would substantially change a power or logarithm, or when subtracting nearly equal estimates would erase the result. Clay also keeps the source when a tiny intermediate value would lose too much precision. Try simplifying the expression. Read the expression and parameter values below the graph. Open **Curve readings** to compare nine evenly spaced samples. If the interval is too narrow for nine distinct positions, widen it to get a preview. The table stays open and updates when you move a slider linked to that curve. A plot samples the curve and can miss a narrow peak. If Clay detects a peak it cannot resolve in a fraction or exponential term, even one containing an absolute value or square root, it keeps the source visible. If you expect a sharp change or Clay shows the source, ask for a smaller range around the point of interest. Split the range at any known discontinuity. Clay can show the source if rounding hides whether a divisor is zero or a logarithm has a positive input. If a large angle causes a calculation to fall back to source, ask for the angle in radians with whole turns removed.

For a contour or surface plot, supply a rectangular grid with the same number of values in each row. Stronger blue indicates higher contour values. If all samples are equal, the plot shows one colour and the common value. When the values are too close to interpolate, the colour changes at cell boundaries. To inspect exact values, open **Surface heights (Y)**, **Contour samples** or **3D point coordinates** below the plot.

To compare distributions, ask for a histogram or a box plot. A value on a histogram boundary belongs to the bin that starts there. The last bin also includes its upper boundary. If the values are too close to form distinct bins, Clay keeps the histogram source. For confidence intervals, supply a distinct label and the lower and upper bounds for each row. A dot marks an interval whose bounds are equal. Use distinct labels after trimming spaces. For a function plot, Clay samples `x` across the interval. Give adjustable parameters other names than `x`, `pi` and `e`. Supply one value per heatmap cell. In a Sankey diagram, keep flows moving in one direction without loops and use up to 40 distinct names. Open **Vector values** below a vector field to read each starting point and its horizontal and vertical components. You can also explore a heatmap, trace flows in a Sankey diagram, inspect a vector field or compare contour bands with a 3D surface. A small flow can be thinner than one pixel. Open **Flow values** under a Sankey diagram to read each connection and its weight. Scroll across wide diagrams. Match numbered labels to the full names in the list. Vector arrows scale to the largest absolute start or end coordinate, even for very small values. If an arrow is part of a name, the list labels the source and destination separately. Use a 3D scatter plot for individual points.

For language work, ask for a sentence tree or put passages and translations side by side. A family tree can show more than one parent per person.

Ask for a timeline to compare project phases or milestones. Use calendar dates from year 0001 to 9999. An event can start and finish on the same day, but cannot finish before it starts. Clay sorts events by start date and shows their durations on a shared scale. Set **Start date** or **End date** to show events that overlap the range, including both dates. Choose **Reset date filter** to restore all events.

For a dependency diagram, ask for a directed graph in Graphviz DOT syntax, such as `digraph Build { Source -> Tests -> Release; }`. Clay lays out up to 100 nodes and 150 edges with Dagre. Use simple identifiers or quoted names. Attributes, subgraphs and Graphviz layout options are unsupported.

Ask for ASCII art or coloured ANSI output to keep spaces and line breaks intact. Clay displays colours, bold and underlining. Terminal commands and link escape sequences fall back to the source.

GeoJSON replies plot supplied points, routes and polygons without fetching map tiles. Keep a map within 200 features, 500 shapes and 5,000 positions. Each part of a multipart feature counts as a shape. Close each polygon ring by repeating its first longitude and latitude. Open **Map coordinates** to read each feature’s longitude, latitude and optional altitude. Use **Map layers** to hide or restore groups. To group your own features, use text names of 1 to 64 characters after trimming spaces in `properties.layer`. Features with numeric layer metadata stay ungrouped. You can have up to 12 groups, including ungrouped features. Hover over a shape for its name and value. For regional comparisons, give each polygon a numeric `value`. When only some regions have measurements, grey means **No data**. Zero is a measurement and stays blue. The map uses a flat local projection. Split routes at the antimeridian before plotting.

For a simple 3D arrangement, ask for boxes, spheres, cylinders or triangle meshes. Open **Scene data** to read each object’s position, size, rotation and colour. Use **Rotate**, **Tilt** and **Zoom** to inspect the scene, then **Reset view** to return to its original angle. A tiny mesh can fill the preview. Check the source coordinates for its actual scale. The viewer supports up to 24 shapes and a total of 1,800 mesh triangles. It cannot load external models or scripts.

For a short melody, ask for sheet music in ABC notation. Give all notes in an ABC chord the same length. If their lengths differ, Clay shows the source. Open **Score data** to read pitches, chords and rests in order. Lengths are fractions of a whole note, so 0.25 means a quarter note. If a note needs more than one symbol to show its length, ask for tied notes. Split rests longer than a whole note into shorter rests if the score falls back to source. Clay displays one tune with up to 400 notes or rests. Each rest symbol (`z`, `x` or `Z`) counts once towards the limit. Expand the score for easier reading or download the `.abc` source. Playback and custom directives are unavailable.

For a small molecule, ask for a 2D sketch from one SMILES string. Clay previews a single connected structure with up to 160 characters, 64 atoms and 16 digits. If a ring label is missing its partner, Clay shows the source instead. Check that each ring closes, as in `C1CC1`. The preview does not verify chemical validity.

## Plans and todos

Providers can expose plans or todo updates in the conversation. These help explain sequencing and progress. Availability and rendering depend on the runtime.

Read an unchecked item as remaining work. A checked item reflects the agent's reported task state; inspect the supporting result for important actions. Ask for a revised plan if the scope changes substantially.

Use [Scheduled Tasks](/docs/scheduled-tasks) to run project work at a particular time, or [Issues](/docs/issues) to track work beyond this conversation.

## Questions and reviews

A structured question asks you for missing information. Answer in the card, including a free-text clarification where needed. A permission/review card asks about a specific action and target. Read it before approving.

If work appears idle, look for an unanswered question, pending permission, rate-limit notice, or paused queue. Sending another ordinary message may only add pending work.

## Preserve useful results

Keep project reference material in repository documents, durable task outcomes in [Project Logs](/docs/project-logs), and reminders in [Notes](/docs/notes). A Mate can keep its reference documents in [Knowledge](/docs/knowledge-documents).

For incomplete or uncertain execution, ask the agent to state what actually happened and what remains. See [Stop and recovery](/docs/stop-recovery) and [Usage and context](/docs/usage-and-context).
