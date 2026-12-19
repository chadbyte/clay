export async function compute(data) {
  var samples = data && data.samples;
  if (!Array.isArray(samples) || samples.length < 64 || samples.length > 48000) throw Error('Invalid samples');
  samples.forEach(function (sample) { if (typeof sample !== 'number' || !Number.isFinite(sample) || sample < -1 || sample > 1) throw Error('Invalid sample'); });
  var rate = data.rate;
  if (!Number.isInteger(rate) || rate < 8000 || rate > 48000) throw Error('Invalid sample rate');
  var columns = Math.min(160, Math.ceil(samples.length / 32));
  var powers = [], peak = 0, frequency = 0;
  // Centre overlapping windows on the signal, including both endpoints.
  // Pool only after analysing every window so short transients survive.
  for (var centre = 0; centre < samples.length + 16; centre += 32) {
    var col = Math.min(columns-1,Math.floor(centre*columns/samples.length));
    var start = centre - 32;
    var row = powers[col] || Array(33).fill(0);
    for (var bin = 0; bin <= 32; bin++) {
      var re = 0, im = 0;
      for (var i = 0; i < 64; i++) {
        var angle = 2 * Math.PI * i * bin / 64;
        var value = (samples[start + i] || 0) * (.5 - .5 * Math.cos(2 * Math.PI * i / 63));
        re += value * Math.cos(angle);
        im -= value * Math.sin(angle);
      }
      var power = Math.hypot(re, im);
      if (power > peak) { peak = power; frequency = bin * rate / 64; }
      row[bin] = Math.max(row[bin],power);
    }
    powers[col] = row;
  }
  return { powers: powers, peak: peak, frequency: frequency, columns: columns, sampleCount: samples.length, rate: rate };
}
