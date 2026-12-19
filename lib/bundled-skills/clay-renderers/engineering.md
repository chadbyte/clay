# Engineering

Use one JSON object in a clay-engineering fence. Supply only concrete data. Keep labels short (60 characters maximum). These views work locally and do not solve circuits or fetch measurements.

## Digital timing and schematics

Supply 1–16 signals of equal length (1–96 samples, names up to 12 characters). Use bits with 0, 1, X (unknown), Z (high impedance), or a bus array of non-empty labels up to 16 characters, one per sample. Consecutive equal bus labels form one span. Optional sampleNs (0.000001–1000000000) sets the interval from time zero. Supply protocol phases explicitly.

    {"kind":"timing","sampleNs":5,"signals":[{"name":"CLK","bits":"01010101"},{"name":"DATA","bits":"00XZ1100"},{"name":"Bus","bus":["Start","Start","Address","Address","ACK","Read","Read","Stop"]}]}

Draw in 640 × 360 units. Supply 1–160 wires as [x1,y1,x2,y2] and 1–48 parts with centre x=30–610, y=40–330. Optional angle is 0, 90, 180 or 270 degrees clockwise. Types are resistor, battery, capacitor, diode, switch, inductor, ground, and, or, not, xor, nand, nor, xnor. Optional junctions are 1–160 [x,y] dots. Gates include individual truth tables. Ground has only the left terminal. Terminals are 30 units either side horizontally before rotation. Two-input gates have inputs at (-30,±10).

    {"kind":"circuit","wires":[[150,180,290,180],[350,180,480,180]],"parts":[{"type":"resistor","x":320,"y":180,"label":"1 kΩ"}]}

## Solids

Use 1–12 independent box, cylinder or sphere parts. Sizes are XYZ extents in integer millimetres (1–1000), positions in mm (±1000), rotations in radians. A cylinder runs along Y. Open Horizontal section to inspect a constant-Y slice of the triangulated shapes. Use Section Y or enter a precise height in Cut at (mm) for thin parts. Typed cuts stay at the chosen height during dimension edits. The slider uses relative height and includes both flat end faces. No boolean operations. A2UI can select complete cases for any kind or drive individual CAD size entries using {"parameter":"width"} and a matching integer slider. Only the shared control edits a linked dimension. Keep positions and rotations literal.

    {"kind":"cad","title":"Mount","parts":[{"type":"box","size":[60,10,40]},{"type":"cylinder","size":[15,20,15],"position":[0,15,0]}]}

Supply optional angles [alpha,beta,gamma] in degrees (default [90,90,90]) for a non-degenerate unit cell. Supply axis lengths in ångströms (0.1–100) and 1–12 sites in fractional coordinates [0,1]. Include boundary sites explicitly. Optional label identifies each site in the fractional and Cartesian coordinate list. Optional colour is six-digit hex.

    {"kind":"crystal","title":"Two sites","cell":[4,4,4],"atoms":[{"xyz":[0,0,0]},{"xyz":[0.5,0.5,0.5],"color":"#df7738"}]}

## Maps and sky

Supply 1–12 named map layers with up to 300 [longitude,latitude] pairs in degrees each. Use points, line or polygon. Limit latitude to ±85°, span to 180° longitude. For GeoJSON, you can include holes, separate polygons and multi-part routes. Clay subtracts holes from the area and measures each route section without joining gaps. Keep rings apart and avoid date-line crossings. Distances and areas are approximate. Optional crs selects the input coordinate system and outputCrs adds a coordinate list per layer. Use EPSG:4326 (lon,lat), EPSG:3857 (metres), EPSG:32601–32660 or EPSG:32701–32760 (WGS 84 UTM north or south, easting and northing in metres). Use the correct hemisphere and the nominal six-degree zone, within three degrees of its central meridian. Wider regional zone exceptions are unsupported. Web Mercator accepts both axes within ±π × 6378137 metres. UTM input allows centimetre rounding at zone edges. UTM easting 100000–900000, northing 0–10000000, latitude 0–84 north or 0–80 south. Alternatively provide geojson instead of layers, a WGS 84 FeatureCollection with up to 12 Point, MultiPoint, LineString, MultiLineString, Polygon or MultiPolygon features. Each feature forms a layer. Use a nonblank label of up to 60 characters in properties.layer or properties.name. The layer label takes precedence. Close GeoJSON rings explicitly. Visible polygons count sites inside or on the projected boundary.

    {"kind":"gis","layers":[{"name":"Route","type":"line","points":[[174,-36],[175,-36]]},{"name":"Start","type":"points","points":[[174,-36]]}]}

Plot supplied positions for 1–200 objects. Include source and epoch, right ascension in degrees (0–360), declination (±90), apparent magnitude (-30–40). Optional lines connect zero-based indices (up to 240 pairs). Optional frame "J2000" adds Galactic longitude and latitude for equatorial J2000 input only. Use planets for computed positions.

    {"kind":"sky","epoch":"Illustrative","source":"Synthetic example","objects":[{"name":"A","ra":120,"dec":30,"mag":1},{"name":"B","ra":180,"dec":-10,"mag":2}],"lines":[[0,1]]}

For FITS use kind "fits", source (description) and base64 (actual supplied file bytes, ≤98000 encoded characters). Whole-file gzip accepted up to 1 MiB decompressed. Two-dimensional primary or IMAGE HDUs only. Optional hdu index 0–15, defaults to primary or first extension if primary is empty. No tables or tile compression. Use BITPIX 8, 16, 32, -32 or -64, axes 1–1024. The image uses BSCALE and BZERO, with blank pixels transparent. Inspect one-based pixel coordinates from the lower left. Observation labels show DATE-OBS or MJD-OBS and optional TIMESYS from the selected header, falling back to a labelled primary-header time when available. Never invent encoded data.

For computed geocentric J2000 positions use UTC (1900–2099, whole seconds) and 1–10 distinct bodies from Sun, Moon, Mercury, Venus, Mars, Jupiter, Saturn, Uranus, Neptune and Pluto. The chart uses uniform markers. The slider shifts the time by up to 365 days within 1900–2099.

    {"kind":"planets","utc":"2025-01-01T00:00:00Z","bodies":["Mars","Jupiter"]}
