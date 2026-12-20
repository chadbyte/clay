# Plots and trees

Use a clay-plot fence with JSON title (1–120 characters), kind and the corresponding data. Only functions take expression, min, max and optional parameters. Supply values only for the other plot types. Use finite numbers within ±1e9, labels up to 64 characters. Do not include transforms, URLs or JavaScript.

- Function on a continuous finite interval, 201 initial samples with bounded adaptive checks. Split at poles and narrow the interval for sharp peaks or rapid oscillations. Sampling can miss features between probes. Use the arithmetic syntax below. {"title":"Height","kind":"function","expression":"a*x^2","parameters":{"a":2},"min":-3,"max":3}
- Histogram, up to 500 samples. {"title":"Duration","kind":"histogram","values":[2,3,4,4,5]}
- Box plot, up to 500 [group,sample] pairs. {"title":"Spread","kind":"box","values":[["A",1],["A",2],["A",4],["A",6]]}
- Supplied intervals, up to 100 [label,low,high] rows with distinct labels after trimming and collapsing whitespace. State what the bounds represent. {"title":"Ranges","kind":"interval","values":[["A",1,3],["B",4,7]]}
- Heatmap, one value per distinct column and row pair. Avoid labels that differ only in whitespace. Use up to 500 [column,row,value] triples. {"title":"Counts","kind":"heatmap","values":[["East","May",3],["West","May",8]]}
- Acyclic flow, up to 40 names and 100 [source,target,positive weight] links. {"title":"Energy","kind":"sankey","values":[["Solar","Grid",4],["Solar","Storage",2]]}
- Up to 400 arrows [x,y,dx,dy]. {"title":"Field","kind":"vector","values":[[1,0,0,1],[0,1,-1,0]]}
- Rectangular grid with 2–30 rows and columns. Use kind contour for bands, surface for 3D heights within ±1000. {"title":"Height","kind":"surface","values":[[1,2,1],[2,4,2],[1,2,1]]}
- Up to 24 XYZ points within ±1000. {"title":"Positions","kind":"scatter3d","values":[[0,0,0],[1,1,2]]}

Use clay-tree with JSON kind syntax (one rooted tree in child order) or genealogy (acyclic, multiple parents possible). Up to 100 nodes with unique IDs of 1 to 64 ASCII letters, digits, underscores or hyphens and 150 parent to child edges. Labels may repeat.

    {"title":"Phrase","kind":"syntax","nodes":[{"id":"s","label":"S"},{"id":"n","label":"NP"},{"id":"v","label":"VP"}],"edges":[["s","n"],["s","v"]]}

Use clay-equation for a numerical result, for example `{"expression":"a*3^2+b","variables":{"a":2,"b":1}}`. Supply up to 32 finite variables. Expressions allow 256 characters and 128 tokens with decimal numbers, parentheses, + - * / ^, pi, e and sin, cos, tan, abs, sqrt, exp, log. Use explicit multiplication and radians. The graph variable x is reserved for sampling.

Reserve pi and e for built-in constants in arithmetic expressions. Never supply them as variable or parameter names.
