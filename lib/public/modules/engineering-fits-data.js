function check(condition) {
  if (!condition) throw Error('Invalid engineering data');
}

// Bound decompressed data independently of the encoded chat payload.
async function unpack(encoded) {
  check(typeof encoded === 'string' && encoded.length <= 98000);
  var bytes = Uint8Array.from(atob(encoded), function (c) { return c.charCodeAt(0); });
  if (bytes[0] !== 31 || bytes[1] !== 139) return bytes;
  var reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  var output = new Uint8Array(1024 * 1024), used = 0;
  try {
    while (true) {
      var chunk = await reader.read();
      if (chunk.done) return output.subarray(0, used);
      check(used + chunk.value.length <= output.length);
      output.set(chunk.value, used);
      used += chunk.value.length;
    }
  } finally {
    await reader.cancel();
  }
}

// Keep the card's decimal digits until the scaled sample is complete.
function coefficient(text) {
  var parts = text.split(/[DE]/);
  var digits = BigInt(parts[0].replace('.', ''));
  if (!digits) return {digits:0n, power:0};
  var power = Number(parts[1] || 0) - (parts[0].split('.')[1] || '').length;
  check(Math.abs(power) <= 400);
  return {digits, power};
}

function scaler(header) {
  if (!header.scale && !header.zero) return function (raw) { return raw; };
  var scale = header.scale || coefficient('1'), zero = header.zero || coefficient('0');
  var power = Math.min(scale.power, zero.power);
  var factor = scale.digits * 10n ** BigInt(scale.power - power);
  var offset = zero.digits * 10n ** BigInt(zero.power - power);
  var bits = new DataView(new ArrayBuffer(8));
  return function (raw) {
    if (!Number.isFinite(raw)) return raw;
    // Preserve the existing refusal of overflowing intermediate products.
    check(Number.isFinite(raw * (header.BSCALE ?? 1)));
    var digits, exponent = power;
    if (Number.isInteger(raw)) digits = BigInt(raw) * factor + offset;
    else {
      // An IEEE sample is an integer times a power of two. Convert the
      // fractional part to decimal without rounding the input first.
      bits.setFloat64(0, raw);
      var field = (bits.getUint32(0) >>> 20) & 2047;
      var places = 1075 - Math.max(field, 1);
      var mantissa = bits.getBigUint64(0) & ((1n << 52n) - 1n);
      if (field) mantissa += 1n << 52n;
      if (raw < 0) mantissa = -mantissa;
      digits = (mantissa * factor + (offset << BigInt(places))) * 5n ** BigInt(places);
      exponent -= places;
    }
    var result = Number(String(digits) + 'e' + exponent);
    check(result !== 0 || digits === 0n);
    return result;
  };
}

function headerAt(bytes, offset) {
  var header = Object.create(null);
  for (var i = offset; i < bytes.length; i += 80) {
    var card = String.fromCharCode(...bytes.subarray(i, i + 80));
    var key = card.slice(0, 8).trim();
    if (key === 'END') {
      header.start = 2880 * Math.ceil((i + 80) / 2880);
      return header;
    }
    if (i === offset) check(key === (offset ? 'XTENSION' : 'SIMPLE'));
    if (card.slice(8, 10) !== '= ') continue;
    if (key === 'DATE-OBS' || key === 'MJD-OBS' || key === 'TIMESYS') {
      check(!(key in header));
      var field = card.slice(10).trim();
      var text = /^'([^']{1,64})'/.exec(field);
      header[key] = text ? text[1].trim() : field.split('/')[0].trim();
      continue;
    }
    if (!['SIMPLE','XTENSION','BITPIX','NAXIS','NAXIS1','NAXIS2','BSCALE','BZERO','BLANK','PCOUNT','GCOUNT'].includes(key)) continue;
    check(!(key in header));
    var value = card.slice(10).split('/')[0].trim();
    if (key === 'SIMPLE' || key === 'XTENSION') {
      check(i === offset && (offset ? /^'IMAGE *'$/.test(value) : value === 'T'));
      header[key] = true;
    } else {
      check(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[DE][+-]?\d+)?$/.test(value));
      if (key === 'BSCALE') header.scale = coefficient(value);
      if (key === 'BZERO') header.zero = coefficient(value);
      header[key] = Number(value.replace('D', 'E'));
      check(Number.isFinite(header[key]));
    }
  }
  throw new Error('Missing FITS header terminator');
}

export async function decode(encoded, hdu) {
  var bytes = await unpack(encoded);
  check(bytes.length % 2880 === 0);
  var offset = 0;
  var primary;
  var observation;
  check(hdu === undefined || (Number.isInteger(hdu) && hdu >= 0 && hdu <= 15));
  for (var index = 0; ; index++) {
    var header = headerAt(bytes, offset);
    check(index ? header.XTENSION && header.PCOUNT === 0 && header.GCOUNT === 1 : header.SIMPLE);
    if (!index) primary = header;
    var metadata = header['DATE-OBS'] || header['MJD-OBS'] ? header : primary;
    var date = metadata['DATE-OBS'] || (metadata['MJD-OBS'] && 'MJD ' + metadata['MJD-OBS']);
    observation = date ? (metadata !== header ? 'Primary header · ' : '') + date +
      (metadata.TIMESYS ? ' (' + metadata.TIMESYS + ')' : '') : null;
    var bits = header.BITPIX;
    check([8, 16, 32, -32, -64].includes(bits));
    var step = Math.abs(bits) / 8;
    var start = header.start;
    if (hdu === undefined) hdu = header.NAXIS === 0 ? 1 : 0;
    if (!index && header.NAXIS === 0 && hdu > 0) {
      offset = start;
      continue;
    }
    check(header.NAXIS === 2);
    var width = header.NAXIS1, height = header.NAXIS2;
    check([width, height].every(function (n) { return Number.isInteger(n) && n > 0 && n <= 1024; }));
    offset = start + 2880 * Math.ceil(width * height * step / 2880);
    check(offset <= bytes.length);
    if (index === hdu) break;
  }
  var data = new DataView(bytes.buffer, start);
  var method = bits < 0 ? 'getFloat' + -bits : bits === 8 ? 'getUint8' : 'getInt' + bits;
  var scalePixel = scaler(header);
  var pixels = new Float64Array(width * height);
  var min = Infinity, max = -Infinity;
  for (var k = 0; k < pixels.length; k++) {
    var raw = data[method](k * step);
    var v = raw === header.BLANK && bits > 0 ? NaN : scalePixel(raw);
    check(!Number.isFinite(raw) || (raw === header.BLANK && bits > 0) || Number.isFinite(v));
    pixels[k] = v;
    if (Number.isFinite(v)) { min = Math.min(min, v); max = Math.max(max, v); }
  }
  var allBlank = min === Infinity;
  if (allBlank) {
    min = null;
    max = null;
  } else check(Number.isFinite(max - min));
  return { width, height, pixels, min, max, hdu, observation, allBlank };
}
