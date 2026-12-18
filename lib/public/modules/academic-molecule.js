import { createViewer } from '../vendor/answer-molecule.js';

// The viewer registers document and window listeners. Keep them in the lifetime
// of this dedicated frame, including when a chat answer is removed or reset.
var host = document.body;
var model = window.frameElement.clayModel;
host.style.cssText = 'margin:0;position:relative;height:100vh;overflow:hidden';
try {
  var viewer = createViewer(host, { backgroundAlpha: 0 });
  viewer.addModel(model.source, model.format, { doAssembly: false, noSecondaryStructure: true });
  if (viewer.selectedAtoms({}).length !== model.count) throw Error('Incomplete model');
  if (model.style === 'cartoon') {
    var backbone = viewer.selectedAtoms({ atom: ['CA', 'P'] });
    if (backbone.length < 2) throw Error('No backbone');
    viewer.setStyle({}, { cartoon: { color: 'spectrum', style: 'trace' } });
  } else {
    viewer.setStyle({}, { stick: { radius: 0.14 }, sphere: { scale: 0.24 } });
  }
  var sites=viewer.selectedAtoms({});
  window.highlightResidue = function (group) {
    function style(selected) {
      return model.style === 'cartoon' ? {cartoon:{color:selected ? 'spectrum' : '#aaaaaa',style:'trace',opacity:selected ? 1 : 0.15}} :
        {stick:{radius:0.14,color:selected ? undefined : '#aaaaaa',opacity:selected ? 1 : 0.15},sphere:{scale:0.24,color:selected ? undefined : '#aaaaaa',opacity:selected ? 1 : 0.15}};
    }
    viewer.setStyle({},style(!group));
    if (group) {
      var indices=sites.filter(function (_,i) { return model.groups[i] === group; }).map(function (atom) { return atom.index; });
      viewer.setStyle({index:indices},style(true));
    }
    viewer.render();
  };
  window.highlightResidue(model.residue);
  viewer.zoomTo();
  viewer.zoom(0.72);
  viewer.render();
  // Disconnected fragments can have backbone names but no drawable trace.
  var sample = document.createElement('canvas');
  sample.width = sample.height = 96;
  var ctx = sample.getContext('2d');
  ctx.drawImage(host.querySelector('canvas'), 0, 0, 96, 96);
  var pixels = ctx.getImageData(0, 0, 96, 96).data;
  if (!pixels.some(function (value, i) { return i % 4 === 3 && value; })) throw Error('Empty model');
  var initial = viewer.getView();
  window.adjustView = function (label) {
    if (label === 'Reset camera') viewer.setView(initial.slice());
    else if (label === 'Zoom in' || label === 'Zoom out') viewer.zoom(label === 'Zoom in' ? 1.2 : 1 / 1.2);
    else if (label === 'Tilt up' || label === 'Tilt down') viewer.rotate(label === 'Tilt up' ? 15 : -15, 'x');
    else viewer.rotate(label === 'Rotate left' ? -15 : 15, 'y');
    viewer.render();
  };
  host.dataset.ready = 'true';
  model.ready();
} catch (error) {
  host.style.cssText = 'color:CanvasText;background:Canvas;font:14px system-ui';
  host.textContent = 'This view needs WebGL and compatible atom records. Try the point view.';
}
