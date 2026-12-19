import { node, button } from './answer-view.js';

// Only consume a single atom-site loop with one whitespace-delimited row per atom.
function cifRows(source) {
  var lines = source.trim().split(/\r?\n/);
  var start = lines.findIndex(function (line) { return line.trim().startsWith('_atom_site.'); });
  if (start < 1 || lines[start-1].trim() !== 'loop_') throw new Error('Missing atom loop');
  var names = [], groups = [], model;
  var columns = [];
  while (start < lines.length && lines[start].trim().startsWith('_atom_site.')) {
    var column = lines[start++].trim();
    if (!/^_atom_site\.[A-Za-z0-9_]+$/.test(column)) throw new Error('Invalid column');
    var field = column.slice(11).toLowerCase();
    if (columns.includes(field) || columns.length >= 128) throw Error('Invalid atom columns');
    columns.push(field);
  }
  var keys = ['type_symbol','cartn_x','cartn_y','cartn_z','label_asym_id','label_seq_id','label_comp_id'];
  var indices = keys.map(function (key) { return columns.indexOf(key); });
  if (indices.includes(-1)) throw new Error('Missing columns');
  var atomName = columns.indexOf('label_atom_id');
  var record = columns.indexOf('group_pdb');
  var number = columns.indexOf('pdbx_pdb_model_num');
  var rows = [];
  for (; start < lines.length; start++) {
    var line = lines[start].trim();
    if (line === '#' || line === 'loop_' || line.startsWith('_')) break;
    if (!line) continue;
    var values = line.split(/\s+/);
    if (values.length !== columns.length) throw new Error('Unsupported atom row');
    if (number >= 0) {
      if (model !== undefined && model !== values[number]) throw Error('Use one model');
      model = values[number];
    }
    var name = (values[atomName] || values[indices[0]]).replace(/^"(.+)"$/, '$1');
    if (!/^[a-zA-Z0-9'*+-]{1,12}$/.test(name)) throw Error('Invalid atom name');
    names.push(name);
    groups.push(values[record] === 'HETATM' ? 'HETATM' : 'ATOM');
    rows.push(indices.map(function (i) { return values[i]; }));
  }
  if (lines.slice(start).some(function (line) { return /^_atom_site\./i.test(line.trim()); })) throw Error('Use one atom loop');
  return { rows: rows, names: names, groups: groups };
}

// Rebuild only the validated table. The WebGL parser needs IDs even for minimal excerpts.
function atomTable(cif) {
  var fields = ['group_PDB','id','label_atom_id','auth_seq_id','type_symbol','Cartn_x','Cartn_y',
    'Cartn_z','label_asym_id','label_seq_id','label_comp_id'];
  var header = fields.map(function (key) { return '_atom_site.' + key; });
  var data = cif.rows.map(function (row, i) {
    return [cif.groups[i], i + 1, cif.names[i], row[5]].concat(row).join(' ');
  });
  return ['data_model','loop_'].concat(header, data, '#').join('\n');
}

function pdbRows(source) {
  var records = source.split(/\r?\n/);
  if (records.filter(function (line) { return line.startsWith('MODEL '); }).length > 1) throw new Error('Use one model');
  return records.filter(function (line) { return /^(?:ATOM  |HETATM)/.test(line); }).map(function (line) {
    return [line.slice(76,78).trim() || line.slice(12,16).trim().replace(/^\d+/, '')[0],
      line.slice(30,38).trim(), line.slice(38,46).trim(), line.slice(46,54).trim(),
      line.slice(21,22).trim() || '-', line.slice(22,27).trim(), line.slice(17,20).trim()];
  });
}

function renderSelected(root, spec, camera = {}) {
  if (['pdb','cif','atoms'].filter(function (key) { return Object.hasOwn(spec,key); }).length !== 1) throw new Error('Use one structure');
  var rows = spec.atoms;
  if (spec.pdb !== undefined) rows = pdbRows(spec.pdb);
  var cif = spec.cif !== undefined ? cifRows(spec.cif) : null;
  if (cif) rows = cif.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > 1500) throw new Error('Invalid atoms');
  var low = [Infinity, Infinity, Infinity];
  var high = [-Infinity, -Infinity, -Infinity];
  var groups = new Map();
  var colours = new Map([['C','#8493a7'], ['N','#4577da'], ['O','#d75355'], ['S','#d1af24'], ['P','#de8930'], ['H','#eee']]);
  var density = new Map();
  var atoms = rows.map(function (row) {
    if (!Array.isArray(row) || row.length < 4 || row.length > 7 ||
        typeof row[0] !== 'string' || !/^[A-Za-z]{1,2}$/.test(row[0]) ||
        !row.slice(4).every(function (s) { return typeof s === 'string' && /^[a-zA-Z0-9.?!_-]{1,12}$/.test(s); })) {
      throw new Error('Invalid atom');
    }
    var xyz = row.slice(1,4).map(function (value, i) {
      if (typeof value === 'string' && /^[-+]?\d+(?:\.\d+)?$/.test(value)) value = Number(value);
      if (!Number.isFinite(value) || Math.abs(value) > 100000) throw new Error('Invalid position');
      low[i] = Math.min(value, low[i]);
      high[i] = Math.max(value, high[i]);
      return value;
    });
    // Limit local density before the viewer attempts pairwise bond inference.
    var cell = xyz.map(function (n) { return Math.floor(n / 2); }).join(',');
    density.set(cell, (density.get(cell) || 0) + 1);
    var group = row.slice(4).join(' ');
    if (group) groups.set(group, true);
    return { xyz:xyz, group:group, colour:colours.get(row[0].toUpperCase()) || '#38a28f' };
  });
  var centre = low.map(function (n,i) { return (n + high[i]) / 2; });
  var span = Math.max(1, Math.hypot.apply(Math, high.map(function (n,i) { return n - low[i]; })));
  var canvas = node('canvas');
  canvas.width = 800;
  canvas.height = 560;
  canvas.style.cssText = 'width:100%;max-width:600px;display:block;margin:auto';
  canvas.setAttribute('aria-label', '3D atom positions coloured by element');
  var ctx = canvas.getContext('2d');
  var select = node('select');
  select.setAttribute('aria-label', 'Highlight residue');
  var all = node('option', 'All residues');
  all.value = '';
  select.appendChild(all);
  groups.forEach(function (_, name) {
    var option = node('option', name === all.textContent ? name + ' (single group)' : name);
    option.value = name;
    select.appendChild(option);
  });
  select.onchange = function () {
    draw();
    var frame=root.querySelector('iframe');
    if (frame?.clayModel) frame.clayModel.residue=select.value;
    frame?.contentWindow?.highlightResidue?.(select.value);
  };
  root.append(canvas, node('small', 'Atom positions only · no inferred bonds. C grey, N blue, O red, S yellow, P orange, H white, others teal.'), node('br'));
  if (groups.size) root.appendChild(select);
  function slider(name, min, max, value) {
    var input = node('input');
    input.type = 'range';
    input.min = min;
    input.max = max;
    input.value = value;
    input.oninput = draw;
    var label = node('label', name);
    label.appendChild(input);
    root.appendChild(label);
    return input;
  }
  var turn = slider('Rotate', -180, 180, camera.turn ?? 0);
  var tilt = slider('Tilt', -90, 90, camera.tilt ?? 0);
  var zoom = slider('Zoom', 50, 500, camera.zoom ?? 100);
  function draw() {
    camera.turn = turn.valueAsNumber;
    camera.tilt = tilt.valueAsNumber;
    camera.zoom = zoom.valueAsNumber;
    var a = camera.turn * Math.PI / 180;
    var b = camera.tilt * Math.PI / 180;
    var scale = 5 * camera.zoom / span;
    ctx.clearRect(0,0,800,560);
    var radius = Math.max(3,Math.min(scale*0.55,28));
    atoms.forEach(function (atom) {
      var x = atom.xyz[0]-centre[0], y = atom.xyz[1]-centre[1], z = atom.xyz[2]-centre[2];
      var rotated = z*Math.cos(a)-x*Math.sin(a);
      atom.x = 400+scale*(x*Math.cos(a)+z*Math.sin(a));
      atom.y = 280-scale*(y*Math.cos(b)-rotated*Math.sin(b));
      atom.z = rotated*Math.cos(b)+y*Math.sin(b);
    });
    atoms.sort(function (x,y) { return x.z-y.z; });
    atoms.forEach(function (atom) {
      ctx.beginPath();
      ctx.arc(atom.x,atom.y,radius,0,2*Math.PI);
      ctx.fillStyle = atom.colour;
      ctx.globalAlpha = select.value && atom.group !== select.value ? 0.12 : 1;
      ctx.fill();
      ctx.strokeStyle = 'rgba(40,55,75,.4)';
      ctx.stroke();
    });
  }
  root.appendChild(button('Reset view', function () {
    turn.value = tilt.value = 0;
    zoom.value = 100;
    select.value = '';
    draw();
  }));
  if (spec.pdb || spec.cif) {
    var controls = node('div');
    while (root.firstChild) controls.appendChild(root.firstChild);
    var mode = node('select');
    mode.setAttribute('aria-label', 'Structure representation');
    ['Points', 'Ball and stick', 'Backbone cartoon'].forEach(function (style) {
      mode.appendChild(node('option', style));
    });
    var preview = node('div');
    root.append(mode, select, controls, preview);
    mode.addEventListener('change', function () {
      controls.hidden = mode.selectedIndex !== 0;
      preview.replaceChildren();
      if (!controls.hidden) return;
      if (Math.max.apply(null, Array.from(density.values())) > 16) {
        preview.appendChild(node('p', 'Too many overlapping atoms for bond inference. Use Points.'));
        return;
      }
      var frame = node('iframe');
      frame.title = mode.value;
      frame.style.cssText = 'display:block;width:100%;height:340px;border:0';
      // Pass only the validated coordinate table. Exclude assemblies, symmetry
      // instructions and unrelated records from the third-party parser.
      var source = spec.pdb ? spec.pdb.split(/\r?\n/).filter(function (line) {
        return /^(ATOM  |HETATM)/.test(line);
      }).join('\n') : atomTable(cif);
      var actions = node('div');
      actions.hidden = true;
      frame.clayModel = { residue:select.value, groups:rows.map(function (row) { return row.slice(4).join(' '); }), count: atoms.length, ready: function () { actions.hidden = false; }, source: source, format: spec.pdb ? 'pdb' : 'cif', style: mode.selectedIndex === 1 ? 'stick' : 'cartoon' };
      function loadViewer() {
        var doc = frame.contentDocument;
        if (!doc || doc.querySelector('script')) return;
        var script = doc.createElement('script');
        script.type = 'module';
        script.src = new URL('../modules/academic-molecule.js', import.meta.url).href;
        doc.body.appendChild(script);
      }
      frame.addEventListener('load', loadViewer);
      preview.append(frame, node('small', 'Drag to rotate and scroll to zoom. Displayed bonds are inferred.'));
      ['Rotate left','Rotate right','Tilt up','Tilt down','Zoom in','Zoom out','Reset camera'].forEach(function (label) {
        var action = button(label, function () { frame.contentWindow?.adjustView?.(label); });
        action.style.minHeight = '32px';
        actions.appendChild(action);
      });
      actions.setAttribute('role', 'group');
      actions.setAttribute('aria-label', 'Camera controls');
      preview.appendChild(actions);
      loadViewer();
    });
  }
  // Keep the validated source order, independently of depth sorting and camera mode.
  var coordinates = node('details');
  coordinates.className = 'atom-coordinates';
  coordinates.appendChild(node('summary', 'Atom coordinates'));
  coordinates.appendChild(node('p', 'Source coordinates before camera rotation. PDB and mmCIF positions are in Å.'));
  var values = node('pre', rows.map(function (row, index) {
    return 'Atom ' + (index + 1) + ' · ' + row[0] + ' · Position: ' + row.slice(1, 4).join(', ') +
      (row.length > 4 ? ' · Residue: ' + row.slice(4).join(' ') : '');
  }).join('\n'));
  values.style.cssText = 'white-space:pre;overflow:auto';
  values.tabIndex = 0;
  values.setAttribute('role', 'region');
  values.setAttribute('aria-label', 'Source atom coordinates');
  coordinates.appendChild(values);
  root.appendChild(coordinates);
  draw();
  return 'Atomic structure · ' + atoms.length + ' atoms';
}

// Select one alternate identifier globally; shared sites remain in every view.
export function render(root, spec) {
  var alternatives = new Set();
  var lines, column = -1, start = -1;
  if (typeof spec.pdb === 'string') {
    lines = spec.pdb.split(/\r?\n/);
    lines.forEach(function (line) {
      if (/^(ATOM  |HETATM)/.test(line) && line[16]?.trim()) alternatives.add(line[16]);
    });
  } else if (typeof spec.cif === 'string') {
    lines = spec.cif.split(/\r?\n/);
    var fields = [];
    lines.forEach(function (line,i) {
      if (line.trim().startsWith('_atom_site.')) { fields.push(line.trim().toLowerCase()); start=i+1; }
    });
    column = fields.indexOf('_atom_site.label_alt_id');
    if (column >= 0) for (var i=start;i<lines.length;i++) {
      var line=lines[i].trim();
      if (line === '#' || line === 'loop_' || line.startsWith('_')) break;
      if (!line) continue;
      var alt=line.split(/\s+/)[column];
      if (alt && !['.','?'].includes(alt)) alternatives.add(alt);
    }
  }
  if (!alternatives.size) return renderSelected(root,spec);
  if (alternatives.size > 16 || Array.from(alternatives).some(function (id) { return !/^[A-Za-z0-9]{1,4}$/.test(id); })) throw Error('Invalid alternate conformations');
  var choice=node('select');
  choice.setAttribute('aria-label','Alternate conformation');
  Array.from(alternatives).sort().forEach(function (id) { choice.append(node('option',id)); });
  var body=node('div');
  body.previewController=root.previewController;
  root.append(choice,body);
  var camera = {};
  function update() {
    var mode=body.querySelector('[aria-label="Structure representation"]')?.selectedIndex || 0;
    var residue=body.querySelector('[aria-label="Highlight residue"]')?.value || '';
    var copy=Object.assign({},spec);
    if (spec.pdb !== undefined) copy.pdb=lines.filter(function (line) {
      return !/^(ATOM  |HETATM)/.test(line) || !line[16]?.trim() || line[16]===choice.value;
    }).map(function (line) { return /^(ATOM  |HETATM)/.test(line) ? line.slice(0,16)+' '+line.slice(17) : line; }).join('\n');
    else {
      var inRows=false;
      copy.cif=lines.filter(function (line,i) {
        if(i===start) inRows=true;
        if(inRows && (line.trim()==='#' || line.trim()==='loop_' || line.trim().startsWith('_'))) inRows=false;
        if(!inRows || !line.trim()) return true;
        var alt=line.trim().split(/\s+/)[column];
        return ['.','?',choice.value].includes(alt);
      }).join('\n');
    }
    var expanded = body.querySelector('.atom-coordinates')?.open;
    body.replaceChildren();
    var title=renderSelected(body,copy,camera);
    if (expanded) body.querySelector('.atom-coordinates').open = true;
    var highlight=body.querySelector('[aria-label="Highlight residue"]');
    if(highlight && Array.from(highlight.options).some(function (option) { return option.value===residue; })) {
      highlight.value=residue; highlight.onchange();
    }
    var representation=body.querySelector('[aria-label="Structure representation"]');
    if(representation && mode) { representation.selectedIndex=mode; representation.dispatchEvent(new Event('change')); }
    return title;
  }
  choice.onchange=function () {
    try { update(); } catch (error) { body.textContent='This conformation cannot be displayed. Choose another conformation or inspect the source.'; }
  };
  return update();
}
