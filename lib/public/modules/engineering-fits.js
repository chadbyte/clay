import { node, button } from './answer-view.js';
import { name, slider } from './engineering-utils.js';

import { reserveCanvas } from './answer-registry/resources.js';
import { runCalculation } from './answer-calculation.js';

export async function fits(root, spec) {
  var source = name(spec.source);
  var img = await runCalculation('fits', spec, root.previewController?.signal);
  var canvas = node('canvas');
  reserveCanvas(root.previewController?.signal, canvas, img.width, img.height);
  canvas.width = img.width;
  canvas.height = img.height;
  canvas.style.width = '100%';
  canvas.style.maxWidth = Math.min(640, 640 * img.width / img.height) + 'px';
  canvas.style.margin = 'auto';
  canvas.style.imageRendering = 'pixelated';
  canvas.style.display = 'block';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', source);
  var ctx = canvas.getContext('2d');
  var image = ctx.createImageData(img.width, img.height);
  var brightness = 0, contrast = 100;
  var low = img.min, high = img.max;
  var revision = 0;
  async function draw() {
    var ticket = ++revision;
    for (var i = 0; i < img.pixels.length; i++) {
      if (i && i % 32768 === 0) {
        await new Promise(function (resolve) { setTimeout(resolve, 0); });
        if (ticket !== revision || root.previewController?.signal.aborted) return;
      }
      var v = img.pixels[i];
      var j = 4 * ((img.height - 1 - Math.floor(i / img.width)) * img.width + i % img.width);
      var ratio = high === low ? 0.5 : Math.max(0, Math.min(1, (v - low) / (high - low)));
      var grey = 255 * (0.5 + (ratio - 0.5) * contrast / 100 + brightness / 100);
      image.data[j] = image.data[j + 1] = image.data[j + 2] = grey;
      image.data[j + 3] = Number.isFinite(v) ? 255 : 0;
    }
    ctx.putImageData(image, 0, 0);
  }
  await draw();
  root.appendChild(canvas);
  var light = slider(root, 'Brightness', -100, 100, 0, function (v) { brightness = v; draw(); });
  var gain = slider(root, 'Contrast', 1, 500, 100, function (v) { contrast = v; draw(); });
  light.disabled = gain.disabled = img.allBlank;
  var extent = img.allBlank ? 'All pixels are blank' : img.min + ' to ' + img.max;
  root.appendChild(node('small', spec.source + ' · HDU ' + img.hdu + ' · ' + img.width + ' × ' + img.height + ' · ' + extent +
    ' · ' + (img.observation ? 'Observation · ' + img.observation : 'Observation time unavailable')));
  var range = node('div');
  range.className = 'engineering-range';
  function field(label, value) {
    var wrap = node('label', label);
    var input = node('input');
    input.type = 'number';
    input.step = 'any';
    input.value = value ?? '';
    input.disabled = img.allBlank;
    wrap.appendChild(input);
    range.appendChild(wrap);
    return input;
  }
  var bottom = field('Black level', low), top = field('White level', high);
  var status = node('output');
  function stretch() {
    var a = bottom.valueAsNumber, b = top.valueAsNumber;
    if (!Number.isFinite(b-a) || b <= a) {
      status.textContent = 'White level must exceed black level.';
      return;
    }
    status.textContent = '';
    low = a;
    high = b;
    draw();
  }
  bottom.onchange = top.onchange = stretch;
  range.append(button('Reset display', function () {
    low = img.min;
    high = img.max;
    bottom.value = low ?? '';
    top.value = high ?? '';
    light.value = brightness = 0;
    gain.value = contrast = 100;
    status.textContent = '';
    draw();
  }), status);
  root.appendChild(range);
  var x = 1, y = 1;
  var readout = node('output');
  function inspect() {
    var sample = img.pixels[(y-1)*img.width + x-1];
    readout.textContent = 'Pixel (' + x + ', ' + y + ') · ' + (Number.isFinite(sample) ? sample : 'Blank');
  }
  var col = img.width > 1 && slider(root, 'Pixel X', 1, img.width, 1, function (n) { x = n; inspect(); });
  var row = img.height > 1 && slider(root, 'Pixel Y', 1, img.height, 1, function (n) { y = n; inspect(); });
  canvas.addEventListener('click', function (event) {
    var rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    x = Math.max(1, Math.min(img.width, 1 + Math.floor((event.clientX-rect.left)*img.width/rect.width)));
    y = Math.max(1, Math.min(img.height, img.height - Math.floor((event.clientY-rect.top)*img.height/rect.height)));
    if (col) col.value = x;
    if (row) row.value = y;
    inspect();
  });
  root.appendChild(readout);
  inspect();
  return 'FITS image';
}
