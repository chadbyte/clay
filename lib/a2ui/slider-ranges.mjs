// Interpolate the supplied decimal endpoints, not the browser's rounded step.
// A weighted sum can cancel exactly at zero or leave a real, tiny residual.
function decimal(value) {
  var parts = String(value).split('e');
  var fraction = parts[0].split('.')[1] || '';
  return { digits:BigInt(parts[0].replace('.', '')), power:Number(parts[1] || 0) - fraction.length };
}

export function stops(min, max, steps) {
  var left = decimal(min), right = decimal(max);
  var power = Math.min(left.power, right.power);
  var a = left.digits * 10n ** BigInt(left.power - power);
  var b = right.digits * 10n ** BigInt(right.power - power);
  if (steps === undefined) {
    // Use native continuous input when unit increments cannot reach both ends.
    if (power < 0 && (b - a) % (10n ** BigInt(-power)) !== 0n) return null;
    steps = Math.round(max - min);
  }
  var count = BigInt(steps);
  function index(value) {
    if (value <= min) return 0;
    if (value >= max) return steps;
    var current = decimal(value);
    var scale = 10n ** BigInt(Math.max(0, power - current.power));
    var offset = current.digits * 10n ** BigInt(Math.max(0, current.power - power)) - a * scale;
    var span = (b - a) * scale;
    return Number((2n * offset * count + span) / (2n * span));
  }
  function at(i) {
    if (i <= 0) return min;
    if (i >= steps) return max;
    var weighted = a * (count - BigInt(i)) + b * BigInt(i);
    // Leave at least 20 significant digits even for a one-unit residual
    // divided by the largest safe integer step count.
    return Number(String(weighted * 10n ** 36n / count) + 'e' + (power - 36));
  }
  function advance(value, delta) {
    var target = at(index(value) + delta);
    if (delta > 0 ? target > value : target < value) return target;
    // Several decimal stops can round to one binary value. Skip that run
    // in logarithmic time rather than repeatedly selecting the same stop.
    var low = 0, high = steps;
    while (low < high) {
      var mid = low + Math.floor((high - low) / 2);
      if (delta > 0 ? at(mid) <= value : at(mid) < value) low = mid + 1;
      else high = mid;
    }
    return at(delta > 0 ? low : low - 1);
  }
  function position(value) {
    if (value <= min) return 0;
    if (value >= max) return 1;
    var current = decimal(value);
    var scale = 10n ** BigInt(Math.max(0, power - current.power));
    var offset = current.digits * 10n ** BigInt(Math.max(0, current.power - power)) - a * scale;
    return Number(String(offset * 10n ** 36n / ((b - a) * scale)) + 'e-36');
  }
  function fromPosition(value) {
    if (value <= 0) return min;
    if (value >= 1) return max;
    var ratio = decimal(value);
    var places = Math.max(0, -ratio.power);
    var divisor = 10n ** BigInt(places);
    var numerator = ratio.digits * 10n ** BigInt(Math.max(0, ratio.power));
    return Number(String(a * (divisor - numerator) + b * numerator) + 'e' + (power - places));
  }
  return { index, at, steps, advance, position, fromPosition };
}

// Follow only supplied JSON data. Never create a missing path or write
// array metadata such as length when aligning a slider's initial value.
function numericSlot(model, path) {
  if (typeof path !== 'string' || !path.startsWith('/') || path === '/') return null;
  var parts = path.slice(1).split('/');
  for (var i = 0; i < parts.length; i++) {
    var key = parts[i];
    if (!model || typeof model !== 'object' || !Object.hasOwn(model, key)) return null;
    if (Array.isArray(model) && !/^(0|[1-9]\d*)$/.test(key)) return null;
    if (i === parts.length - 1) return Number.isFinite(model[key]) ? {model, key} : null;
    model = model[key];
  }
}

export function alignSliders(surface, inputs = []) {
  // Check the whole surface before snapping any shared model value.
  // Matching endpoints and effective stops make omitted unit steps equivalent
  // to their explicit count, while keeping continuous ranges distinct.
  var shared = new Map();
  surface.components.forEach(function (control) {
    var path = control.value?.['@path'];
    if (control.component !== 'Slider' || typeof path !== 'string') return;
    var range = control.steps === undefined || (Number.isSafeInteger(control.steps) && control.steps > 0) ?
      stops(control.min, control.max, control.steps) : undefined;
    var signature = JSON.stringify([control.min, control.max,
      range === null ? 'continuous' : range ? range.steps : control.steps]);
    if (shared.has(path) && shared.get(path) !== signature) throw Error('Incompatible shared slider ranges');
    shared.set(path, signature);
  });
  var ranges = new Map();
  surface.components.forEach(function (control) {
    if (control.component !== 'Slider') return;
    var path = control.value?.['@path'];
    var linked = path && inputs.some(function (input) { return input.path === path; });
    var steps = control.steps;
    var slot = numericSlot(surface.dataModel, path);
    if (steps === undefined || (Number.isSafeInteger(steps) && steps > 0)) {
      var range = stops(control.min, control.max, steps);
      if (!range) {
        ranges.set(control.id, null);
        return;
      }
      if (!Number.isSafeInteger(range.steps)) return;
      if (slot) slot.model[slot.key] = range.at(range.index(slot.model[slot.key]));
      if (!Number.isSafeInteger(control.min) || !Number.isSafeInteger(control.max) ||
          !Number.isInteger((control.max - control.min) / range.steps)) ranges.set(control.id, range);
    } else {
      if (!linked || !slot) return;
      var probe = document.createElement('input');
      probe.type = 'range';
      probe.min = String(control.min);
      probe.max = String(control.max);
      probe.value = String(slot.model[slot.key]);
      slot.model[slot.key] = probe.valueAsNumber;
    }
  });
  return ranges;
}

// Keep exact model values separate from native range sanitisation. A peer
// can update the model without producing an input event on this element.
export function alignRenderedRanges(root, ranges) {
  if (!ranges.size) return;
  var controls = new WeakMap();
  var active = null;
  function display(input, value) {
    var control = controls.get(input);
    if (control?.normalised) {
      input.min = '0';
      input.max = '1';
      input.value = String(control.range ? control.range.index(value) / control.range.steps : control.track.position(value));
      input.setAttribute('aria-valuemin', String(control.min));
      input.setAttribute('aria-valuemax', String(control.max));
    } else input.value = String(value);
    input.setAttribute('aria-valuenow', String(value));
    input.setAttribute('aria-valuetext', String(value));
    // Chromium may expose its sanitised native valuetext instead of this
    // override. The description preserves the authoritative model reading.
    input.setAttribute('aria-description', 'Value: ' + value);
  }
  var observer = new MutationObserver(function () {
    root.querySelectorAll('input.a2ui-slider').forEach(function (input) {
      var slider = input.closest('a2ui-slider');
      var id = slider?.node?.componentId;
      if (!ranges.has(id)) return;
      if (!controls.has(input)) {
        input.step = 'any';
        var probe = input.cloneNode();
        probe.value = input.min;
        var nativeMin = probe.valueAsNumber;
        probe.value = input.max;
        var min = Number(input.min), max = Number(input.max), nativeMax = probe.valueAsNumber;
        var track = stops(min, max, 1);
        // Native range sanitisation loses low decimal digits before placing
        // the thumb. When the offset dwarfs the span, use a unit track for
        // every position, not just positions whose sampled values round.
        // The conservative ratio leaves broad ranges in their native domain.
        var normalised = max - min <= Math.max(Math.abs(min), Math.abs(max)) * 0.000001;
        controls.set(input, {slider:slider, range:ranges.get(id), min:min, max:max,
          nativeMin:nativeMin, nativeMax:nativeMax, normalised:normalised, track:track});
      }
      display(input, slider.controller.props.value);
    });
  });
  observer.observe(root, {childList:true, subtree:true, characterData:true});
  function publish(input, control, value) {
    display(input, value);
    control.slider.controller.props.setValue(value);
  }
  function pointerValue(input, control, event) {
    var value = input.valueAsNumber;
    if (control.normalised) return control.range ?
      control.range.at(Math.round(value * control.range.steps)) : control.track.fromPosition(value);
    if (value === control.nativeMin) return control.min;
    if (value === control.nativeMax) return control.max;
    return control.range ? control.range.at(control.range.index(value)) : value;
  }
  function adjacent(value, direction) {
    if (value === 0) return direction * Number.MIN_VALUE;
    var bits = new DataView(new ArrayBuffer(8));
    bits.setFloat64(0, value);
    bits.setBigUint64(0, bits.getBigUint64(0) + ((value > 0) === (direction > 0) ? 1n : -1n));
    return bits.getFloat64(0);
  }
  function select(event) {
    var input = event.target;
    var control = controls.get(input);
    if (!control) return;
    var range = control.range;
    var props = control.slider.controller.props;
    var value = input.valueAsNumber;
    var direction = getComputedStyle(input).direction === 'rtl' ? -1 : 1;
    var delta = {ArrowRight:direction, ArrowLeft:-direction, ArrowUp:1, ArrowDown:-1,
      PageUp:10, PageDown:-10};
    if (event.type === 'keydown') {
      if (!Object.hasOwn(delta, event.key) && event.key !== 'Home' && event.key !== 'End') return;
      event.preventDefault();
      if (event.key === 'Home') value = control.min;
      else if (event.key === 'End') value = control.max;
      else if (range) {
        var step = event.key.startsWith('Page') ? Math.sign(delta[event.key]) * Math.max(1, Math.round(range.steps / 10)) : delta[event.key];
        value = range.advance(props.value, step);
      } else {
        value = props.value + delta[event.key] * (control.max - control.min) / 100;
        if (value === props.value) value = adjacent(value, Math.sign(delta[event.key]));
        value = Math.max(control.min, Math.min(control.max, value));
      }
    } else if (control.normalised || active?.input === input) value = pointerValue(input, control, event);
    else if (range) value = range.at(range.index(value));
    event.stopPropagation();
    publish(input, control, value);
  }
  root.addEventListener('pointerdown', function (event) {
    var control = controls.get(event.target);
    if (!control || active || event.button !== 0 || event.isPrimary === false) return;
    active = {input:event.target, control:control, event:event, id:event.pointerId};
    // Capture the admitted pointer so release outside the track is still
    // matched. Synthetic probes may not have an active native pointer.
    try { event.target.setPointerCapture(event.pointerId); } catch (error) { /* No active pointer. */ }
  }, true);
  root.addEventListener('pointermove', function (event) {
    if (active?.id === event.pointerId) active.event = event;
  }, true);
  root.addEventListener('pointerup', function (event) {
    if (!active || active.id !== event.pointerId || event.button !== 0) return;
    var gesture = active;
    active = null;
    publish(gesture.input, gesture.control, pointerValue(gesture.input, gesture.control, event));
  }, true);
  function cancel(event) { if (active?.id === event.pointerId) active = null; }
  root.addEventListener('pointercancel', cancel, true);
  root.addEventListener('lostpointercapture', cancel, true);
  root.addEventListener('input', select, true);
  root.addEventListener('keydown', select, true);
}
