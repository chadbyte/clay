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

Read the summary, then try the available choices, tabs or sliders directly within the answer. Each answer can use a different layout suited to the question. Longer explanations can preserve separate lines for steps or daily plans. The controls use information already supplied in that answer; changing them does not send a message, call a model or fetch updated facts. The status beneath the exploration describes its loading or availability; **Response source** opens the supplied data. To continue with a particular choice, tell the agent in the composer. Selecting an option does not approve an action or answer a pending question card.

The response stays in conversation history. Your exploratory selections are temporary and reset to the original defaults when you reopen it. **Response source** reveals the underlying response data. If the interactive view cannot load, the summary and source remain available. If your sign-in has expired, sign in again and reload the conversation before retrying the view. You can also ask the agent to explain the alternatives in plain text.

While the agent is writing an interactive answer, **Preparing interactive view…** appears in place of its unfinished source. The surrounding explanation continues to appear normally. When the answer finishes, the controls load. If the response ends with incomplete interactive data, the view shows an unavailable notice and keeps the source collapsed under **Response source**.

## Explore charts and data

Ask for a chart to compare values or see a trend. Clay Studio supports bar, line, area and point charts using data included in the answer. **Expand** gives you a larger view. Select **Full screen** to fill the Clay window. **Close** returns to the same preview with your changes intact. On the main workspace, **Open in workbench** opens a separate copy where available. **Reset** restores the original preview. **Response source** shows the supplied data. Use **Copy source** for the clipboard or **Download source** to save a file. Check the data before relying on a conclusion.

If a preview is too large, takes too long or uses an unsupported format version, you can still read the source. Ask for fewer rows or a smaller example. Clay tries the first six shared previews in the order they appear in an answer. Each can contain up to 100,000 characters. Individual formats can have lower limits. Clay prepares graphs and charts in browser workers. If a worker is unavailable or takes longer than ten seconds, Clay keeps the original source visible. Closing a conversation cancels pending calculations.

If a preview grows too large while you explore it, Clay replaces it with the original source. Choose **Reset** to try the original view again, or ask for a simpler chart with inline values and two axes. Remote datasets and custom chart expressions are unsupported.

For a flowchart or sequence diagram, ask for a self-contained diagram without external links or images. If it cannot be displayed, the diagram source stays in the conversation.

For a longer comparison, ask for a searchable table. Use **Filter rows** to search visible columns, select a heading to sort, or use **Columns** to hide fields. In ascending order, numbers and numeric text sort together before other values. For long identifiers, supply the digits as quoted text to preserve their exact order. For example, `"-5"` sorts between `-10` and `-2`.

**Download CSV** includes all matching rows across pages in the current order and only the visible columns. Formula-like text gets a leading apostrophe for spreadsheet safety. Changes reset when you reopen the answer.

Ask for a labelled drawing to illustrate a concept. Clay Studio displays simple static SVG shapes and text. Scripts, embedded pages, external images, animations and linked resources are excluded. Ordinary SVG code examples stay readable as code.

Try asking “Show me how changing the coefficients in y = ax² + b affects the curve and the value at a point.” Move a coefficient slider to update the graph and calculation together. If a starting value falls between slider steps, the preview uses the value shown on the slider. Change just the input point and the curve stays in place. An answer can link up to eight sliders or number fields to as many as three previews. If you clear a linked number field or enter a value outside −1,000,000 to 1,000,000, the previews disappear until you enter a valid number. For CAD dimensions or moving averages, ask for a whole-number slider. A slider that can produce invalid dimensions or periods prevents the linked answer from opening. Switch tabs or select a choice to compare examples supplied in the answer.

Try asking “Show both sites on a map and let me select a site to see its results in a table.” In a linked answer, select a map feature, a bar or point on a chart, a labelled 3D object or candle row, or **Select** beside a CAD part, table row, timeline event or pair of passages. On a linked price chart, moving **Period** also updates the choice. You can also use **Tab** to focus an item and **Enter** or **Space** to select it. The choice control and the other previews update together. Sorting a table or filtering a timeline keeps each item linked to its original choice.

If map points overlap, open **Select a map feature** and choose a feature by its position in the supplied data. Matching chart labels and timeline entries include row or event numbers in their accessible names.

If the reply only shows a static preview, ask for a linked choice with one option per item. Clay supports up to 20 choices and three previews in a group. Selecting an item stays in your browser. Tell Clay your choice in a message if you want it to act on it.

Controls work with data in the reply. Resetting a preview uses the current selection. Reopening the conversation restores the original values.

For a function plot, choose a continuous interval. If Clay cannot resolve a steep change or rapid oscillation, ask for a smaller range. Split the range at any known discontinuity.

To compare distributions, ask for a histogram or a box plot. For confidence intervals, supply the lower and upper bounds. You can also explore a heatmap, trace flows in a Sankey diagram, inspect a vector field or compare contour bands with a 3D surface. Open **Flow values** under a Sankey diagram to read each connection and its weight. Use a 3D scatter plot for individual points.

For language work, ask for a sentence tree or put passages and translations side by side. A family tree can show more than one parent per person.

Ask for a timeline to compare project phases or milestones. Clay sorts events by start date and shows their durations on a shared scale. Set **Start date** or **End date** to show events that overlap the range, including both dates. Choose **Reset date filter** to restore all events.

For a dependency diagram, ask for a directed graph in Graphviz DOT syntax, such as `digraph Build { Source -> Tests -> Release; }`. Clay lays out up to 100 nodes and 150 edges with Dagre. Use simple identifiers or quoted names. Attributes, subgraphs and Graphviz layout options are unsupported.

Ask for ASCII art or coloured ANSI output to keep spaces and line breaks intact. Clay displays colours, bold and underlining. Terminal commands and link escape sequences fall back to the source.

GeoJSON replies plot supplied points, routes and polygons without fetching map tiles. Use **Map layers** to hide or restore groups. To group your own features, use text names in `properties.layer`. Features with numeric layer metadata stay ungrouped. You can have up to 12 groups, including ungrouped features. Hover over a shape for its name and value. For regional comparisons, give each polygon a numeric `value`. When only some regions have measurements, grey means **No data**. Zero is a measurement and stays blue. The map uses a flat local projection. Split routes at the antimeridian before plotting.

For a simple 3D arrangement, ask for boxes, spheres, cylinders or triangle meshes. Use **Rotate**, **Tilt** and **Zoom** to inspect the scene, then **Reset view** to return to its original angle. The viewer supports up to 24 shapes and a total of 1,800 mesh triangles. It cannot load external models or scripts.

For a short melody, ask for sheet music in ABC notation. Clay displays one tune with up to 400 notes or rests. Each rest symbol (`z`, `x` or `Z`) counts once towards the limit. Expand the score for easier reading or download the `.abc` source. Playback and custom directives are unavailable.

For a small molecule, ask for a 2D sketch from one SMILES string. Clay previews a single connected structure with up to 160 characters, 64 atoms and 16 digits. If a ring label is missing its partner, Clay shows the source instead. Check that each ring closes, as in `C1CC1`. The preview does not verify chemical validity.

## Explore calculations and geometry

You can evaluate arithmetic expressions, multiply small matrices, convert common length, mass and time units, calculate with complex numbers or differentiate a polynomial or a function such as `sin(x)`. For addition or subtraction, use matrices of the same size. To multiply matrices, match the number of columns in the first to the number of rows in the second. You can transpose a rectangular matrix or ask for the determinant or inverse of a square matrix.

To explore a curve, ask for a plot linked to a movable point. Drag the point or use **Point x** and **Point y** to change the linked coefficient.

Use `pi` and `e` as constants. Give your own variables other names. For complex arithmetic, each real and imaginary input must be zero or have an absolute value between `1e-12` and `1e12`, inclusive. If a preview falls back to the source, check those limits or ask Clay to rescale the inputs.

For geometry, drag a triangle vertex or change a circle’s radius. For a construction, ask for a movable point, a circle through that point and a distance measurement. Drag the point to see the circle and distance change together. To use the keyboard, select a point under **Move point**, edit **Point x** or **Point y** and press Enter. You can also track intersections, angles and polygon areas. Read the labelled measurements below the construction. If a value is undefined, move the points to restore the intersection or separate the endpoints of the angle.

## Read a paper or compare texts

Supply up to 30 references in BibTeX or CSL JSON. Give each BibTeX entry a distinct key and use unique IDs when supplying CSL JSON. Clay adds a numeric suffix when generated BibTeX keys clash. Each reference can list up to 100 authors and 100 editors. If the formatted bibliography is too large to preview, split the list into smaller groups. Select APA, MLA or Chicago author-date, then use **Copy citation**, **Download BibTeX** or **Download CSL JSON**. Check the draft against the original articles and your style guide.

If you only have a DOI for a journal article, book, book chapter or conference paper, review the identifier and select **Look up on Crossref**. This sends the displayed DOI to Crossref. Opening the response leaves the lookup idle. If the lookup fails, retry or supply the article details directly.

To study a passage, ask for the original and translation side by side. Use **Hide translations** to practise, then reveal them again. Short TEI excerpts can include a simple XML declaration and nested emphasis. For short TEI excerpts, include paragraph identifiers and language tags on each translation. Expand **Notes and variants** to compare readings and their witnesses. You can also ask for a syntax tree or a family tree with distinct people who share a name.

## Explore reactions and molecular structures

For a chemical equation, try `$\ce{2H2 + O2 -> 2H2O}$`. You can include charges, isotopes and separate molecular drawings on each side. For hydrates, use a middle dot as in `CuSO4·5H2O` so the water coefficient stays on the baseline. Check the balancing yourself.

To examine a protein, DNA or RNA structure, supply atom positions or a single model in PDB or mmCIF format. Use up to 1,500 atoms within the 100,000-character limit. For mmCIF, use one atom table with one row per atom. Include atom names for a backbone trace.

If the file includes alternate atom positions, use **Alternate conformation** to select one identifier across the model. Shared atoms remain visible. Use **Highlight residue** to follow a residue when changing representation.

Start in **Points** to rotate, zoom or highlight a residue. For PDB and mmCIF, choose **Ball and stick** or **Backbone cartoon** under **Structure representation**. Drag or use the camera buttons. **Reset camera** restores the starting view. Bonds are inferred from the coordinates. A backbone trace needs connected alpha carbons or phosphorus atoms. If WebGL is unavailable or the atoms overlap too densely, switch back to **Points**. Clay does not predict structures.

For sequence comparisons, supply up to 24 already aligned rows of equal length, each with up to 3,000 columns. A vertical bar marks a shared, gap-free column. Focus the alignment and use the left and right arrows to scroll, or Home and End to jump to either end.

## Inspect circuits and timing

Ask Clay to draw a circuit from the components and connections you supply. Expand **Components and connections** to check the wire endpoints. **Individual gate truth tables** shows each gate in isolation. The diagram does not simulate the circuit.

For a protocol trace, supply equally spaced samples and the interval in nanoseconds. Move **Sample** to read the time and all signal values together. An X means the state is unknown and a Z means high impedance. A bus can show named phases such as Address or Read. Scroll across a long trace to see later samples.

## Explore parts and crystals

Ask for a model made from up to 12 boxes, cylinders or spheres. Adjust the X, Y and Z dimensions in millimetres. For a dimension marked **Linked**, use the shared slider above the model. It updates the model and any related views together. Open **Horizontal section · XZ** and move **Section Y** to inspect the cut through the model. For a thin part, enter its height above or below the origin in **Cut at (mm)**. A typed height stays fixed when you resize a part. Moving **Section Y** switches back to a percentage of the model height. The cut includes both flat end faces. If the plane misses every part, the view shows **No intersection**. Changing dimensions keeps your viewing angle. Curved sections follow the triangles used to draw the model. The parts remain separate.

For a crystal, supply the three cell lengths in ångströms, the cell angles and up to 12 fractional sites. Rotate the cell and expand **Atomic sites** to compare fractional and Cartesian coordinates. Supply boundary sites explicitly. The spheres illustrate positions rather than physical radii.

## Compare locations and observations

Ask for a GIS comparison to measure a route, estimate a polygon’s area or count sites inside it. Toggle layers to compare them at the same scale. Counts include sites on the displayed boundary. Distances and areas use a spherical approximation. For GeoJSON, you can include holes, separate polygons and multi-part routes. Clay subtracts holes from the area and measures each route section without joining gaps. Keep rings apart and avoid date-line crossings. For coordinate conversion, give the input and output systems. Clay supports longitude and latitude in WGS 84, Web Mercator and WGS 84 UTM zones 1–60 in either hemisphere. Choose the nominal six-degree zone that contains your data. If a point falls outside the zone or hemisphere, Clay shows the source instead of invalid coordinates. Wider regional zone exceptions are unsupported. You can reuse the displayed UTM coordinates, rounded to centimetres. Web Mercator values outside the world map are rejected.

For a sky chart, supply positions, a source and a reference epoch. **Centre RA** moves the centre of the chart in right ascension. Equatorial J2000 positions can also be shown in Galactic coordinates. For calculated planet positions, give a UTC date and time from 1900 to 2099. Move **Days from** to compare geocentric positions up to a year either side of that date within the supported period.

If scaling a FITS pixel overflows, Clay shows the source. Blank pixels in a valid image stay blank. For a small FITS observation, supply a two-dimensional primary image or image extension. The inline limit is 98,000 base64 characters, or up to 1 MiB after gzip decompression, with at most 1,024 pixels per axis. The viewer shows the supplied observation time (DATE-OBS or MJD-OBS) and time system when present. It marks times taken from the primary header and reports when no time is available. Adjust **Black level** and **White level** to choose the range, then fine-tune **Brightness** and **Contrast**. Tap a pixel or use **Pixel X** and **Pixel Y** to read its scaled value. Coordinates start at (1, 1) in the lower left. **Reset display** restores the original contrast and range without changing the data.

## Compare code, replay moves and listen to examples

- For a code change, switch between inline and **Side by side** and use **Show unchanged** for context. In a JSON tree, search for a key or value, expand a branch and copy the path or value. Each branch shows up to 50 entries at a time. Select **Show more** for the next group. Search includes entries you have not opened. The JSON explorer keeps long numeric IDs and decimal values intact when you switch views or copy a branch. If an object repeats a key, Clay shows the original source so you can see both values.
- For price history, supply dated open, high, low, close and volume values. Set the first and last row to select a range. Use **Zoom** to narrow the view. Tap a candle or move **Period** to read its prices, volume and moving average. Moving beyond the visible range pans the chart. Prices do not update live.
- For chess or Go, supply a PGN main line or simple SGF record. Use **Previous**, **Next** or the slider. Open **Board position** to read every occupied square or point as you step through moves and variations. Supply the Go board size only once. The move tree groups alternatives under their shared moves. Select **Variation 1** to jump to the first different move. Select **Main line** at the move you want to return to. Each button announces the move number and the move to screen readers. Clay accepts embedded variations or separate records, up to five lines in total. For chess, select **Analyse position** to see legal moves, material balance and immediate checkmates. The draw indicator includes threefold repetition within the supplied line. Go replay counts captures and rejects immediate recapture under the simple ko rule. It does not score territory or check superko.
- For music, supply a short MIDI example, guitar or bass tablature, or a MusicXML excerpt with up to eight parts. Standard MIDI playback follows tempo changes, velocity and sustain. Volume and expression apply when each note starts. Program changes select synthesised tones. MusicXML follows tempo changes from 40 to 240 BPM on sixteenth-note boundaries. Conflicting MIDI tempos at the same instant show the source. MusicXML shows written pitches and plays the transposed notes. Ties sustain across measures and short grace notes take time from the following note. Simple repeats appear in playback order across all parts. Nested repeats and alternate endings show the original source. A score or tab containing only rests plays silently. Loops include silent beats at the end of a tab or MIDI track.
- For 64 to 48,000 mono samples at 8,000 to 48,000 Hz, compare the waveform and spectrogram. A standalone audio example can contain up to 1,300,000 characters. This allows one second of samples at 48,000 Hz or six seconds at 8,000 Hz. Set the start and end percentages, select **Loop** to repeat that interval, then select **Play**. Select **Stop** to finish. Changing the interval stops playback. Audio does not start automatically.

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
