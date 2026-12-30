# Mathematics and geometry

Use inline JSON for bounded symbolic derivatives, matrix operations, and interactive geometry. Use one calculation per math object. Legacy products with a and b accept up to 16 rows and columns per matrix. Avoid division by a constant zero. Use radius only for standalone circles and omit it for constructions with objects. Keep expressions and constructions small and use only the fields shown below.

## Symbolic derivative

`derivative` is an expression string of at most 128 characters. `variable` is one lowercase letter (defaults to `x`). Expressions may contain finite numeric constants, that variable, `pi` or `e`, the operators `+`, `-`, `*`, `/`, `^`, parentheses, and one-argument calls to `sin`, `cos`, `tan`, `abs`, `sqrt`, `exp`, or `log`. Implicit multiplication and other syntax are unsupported. Expression trees are limited to depth 12 and 40 nodes.

Inline example: `{"kind":"math","derivative":"sin(x^2) + 3*x","variable":"x"}`

## Matrices

`matrix` is a nonempty rectangular array of finite numbers with at most 12 rows and 12 columns. Operations are `det`, `inv`, `transpose`, `add`, `subtract`, and `multiply`. Binary operations also require an `other` matrix with the same input bounds. Addition and subtraction require identical shapes. For multiplication the first matrix’s column count must equal the second matrix’s row count. Determinants and inverses require square matrices.

Inline examples: `{"kind":"math","matrix":[[1,2],[3,4]],"operation":"det"}` and `{"kind":"math","matrix":[[1,2],[3,4]],"operation":"multiply","other":[[2],[1]]}`

## Geometry construction

Use `{"kind":"geometry","objects":[...]}` with 1 to 80 objects. IDs are unique alphanumeric strings starting with a letter, up to 30 characters. Optional labels are alphanumeric and up to 20 characters. Coordinates are finite numbers from -100 to 100. List each parent object before the object that uses it.

Supported objects and parents:

- `point` and `freePoint`: numeric `x` and `y`; `freePoint` can be dragged.
- `segment` and `line`: `points` contains exactly two earlier `point`, `freePoint`, or `intersection` IDs.
- `circle`: `center` and `through` refer to earlier `point`, `freePoint`, or `intersection` objects.
- `intersection`: `first` and `second` refer to earlier lines, segments, circles, or perpendiculars. Optional `index` selects branch 0 or 1 (default 0).
- `perpendicular`: `point` refers to an earlier point or intersection; `line` refers to an earlier line, segment, or perpendicular.
- `measurement`: distance uses two earlier points/intersections via `points`, or legacy `first` and `second`; angle uses three via `points` (vertex is second); area uses 3 to 20 via `points`. Measurements update when draggable points move.

Inline example: `{"kind":"geometry","objects":[{"id":"A","type":"freePoint","x":0,"y":0},{"id":"B","type":"point","x":5,"y":0},{"id":"C","type":"point","x":2,"y":3},{"id":"AB","type":"segment","points":["A","B"]},{"id":"distance","type":"measurement","first":"A","second":"B"},{"id":"angle","type":"measurement","measure":"angle","points":["A","B","C"]},{"id":"area","type":"measurement","measure":"area","points":["A","B","C"]}]}`

A geometry construction can include one linkedPlot. Example: `{"kind":"geometry","objects":[{"id":"A","type":"freePoint","x":1,"y":2}],"linkedPlot":{"point":"A","axis":"x","parameter":"a","plot":{"kind":"function","title":"Slope","min":-1,"max":1,"expression":"a*x"}}}`. Use x or y from a freePoint. The plot changes locally.
