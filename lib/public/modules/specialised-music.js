import { check, node, button, number, plot, range } from './specialised-controls.js';
import { reserve } from './answer-registry/resources.js';
import { runCalculation } from './answer-calculation.js';

function tablature(root, data) {
  check(!Object.hasOwn(data, 'instrument') || ['guitar', 'bass'].includes(data.instrument));
  var tuning = data.instrument === 'bass' ? [43,38,33,28] : [64,59,55,50,45,40];
  check(Array.isArray(data.frets) && data.frets.length > 0 && data.frets.length <= 64);
  var events = [];
  var lines = tuning.map(function (base, index) {
    return (tuning.length === 4 ? 'GDAE' : 'eBGDAE')[index] + '|' + data.frets.map(function (chord, beat) {
      check(Array.isArray(chord) && chord.length === tuning.length);
      var fret = chord[index];
      if (fret === null) return '----';
      check(Number.isInteger(fret) && fret >= 0 && fret <= 24);
      events.push([base+fret,beat,1]);
      return '-' + String(fret).padEnd(3,'-');
    }).join('');
  });
  root.append(node('pre', lines.join('\n')));
  return events;
}

function piano(root, events, beats, smf) {
  var last = beats || 0, min = 127, max = 0;
  if (beats && !events.length) {
    root.append(node('small','Rests · ' + beats + ' beats'));
    return beats;
  }
  check(Array.isArray(events) && events.length > 0 && events.length <= 384);
  events.forEach(function (e) {
    check(Array.isArray(e) && e.length === 3 && Number.isInteger(e[0]));
    number(e[0],0,127);
    // A file can span 480 seconds at 240 BPM with up to 32767 ticks per beat.
    number(e[1],0,smf ? 1920 : 256);
    number(e[2],smf ? 1/32767 : beats ? .0001 : .01,smf ? 1920 : beats || 64);
    min = Math.min(min,e[0]); max = Math.max(max,e[0]); last = Math.max(last,e[1]+e[2]);
  });
  var ctx = plot(root,'Piano roll',720,160);
  var h = Math.min(24,160/(max-min+1));
  ctx.fillStyle = '#288e97';
  events.forEach(function (e) { ctx.fillRect(e[1]/last*720,(max-e[0])*h,Math.max(1,e[2]/last*720-1),h*.9); });
  root.append(node('small','MIDI ' + min + '–' + max + ' · ' + last + ' beats'));
  return last;
}

async function waveform(root, data) {
  var samples = data.samples;
  var spectrum = await runCalculation('spectrum', data, root.previewController?.signal);
  var rate = spectrum.rate;
  var ctx = plot(root,'Waveform and frequency spectrum',720,240);
  ctx.strokeStyle = '#22979c';
  samples.forEach(function (v,i) { ctx.lineTo(i*720/samples.length,50-v*49); });
  ctx.stroke();
  for (var col=0; col<spectrum.columns; col++) {
    for (var bin=0; bin<=32; bin++) {
      var power=spectrum.powers[col][bin];
      ctx.fillStyle = 'hsl(197,70%,' + (8+24*Math.log1p(power)) + '%)';
      ctx.fillRect(col*720/spectrum.columns,236-bin*4,720/spectrum.columns+1,4);
    }
  }
  root.append(node('small','0–' + rate/2 + ' Hz · Peak bin ' + spectrum.frequency + ' Hz · ' + spectrum.sampleCount + ' samples'));
  return samples.length/rate;
}

function controls(root, data, events, duration, beat) {
  var context, observer, finished, release;
  var status = node('output');
  function stop() {
    clearTimeout(finished);
    if (release) { release(); release = null; }
    if (observer) observer.disconnect();
    if (context) context.close().catch(function () {});
    context = null;
    status.textContent = 'Stopped';
  }
  var loop = node('input'), label = node('label','Loop');
  loop.type = 'checkbox';
  label.prepend(loop);
  loop.onchange = stop;
  root.previewController?.signal.addEventListener('abort',stop,{once:true});
  var from = range('Start percentage',99,0,stop);
  var to = range('End percentage',100,100,stop);
  async function play() {
    stop();
    var start = from.valueAsNumber*duration/100, end = to.valueAsNumber*duration/100;
    if (end <= start) { status.textContent = 'End must follow start'; return; }
    try {
      context = new AudioContext();
      observer = new MutationObserver(function () { if (!root.isConnected || !root.contains(controls)) stop(); });
      observer.observe(document.body,{childList:true,subtree:true});
      var active = context;
      var now = context.currentTime;
      if (events) {
        var target = context;
        if (loop.checked) {
          var frames = Math.max(1, Math.round((end-start)*32000));
          var free = reserve(null,frames*4,0);
          try { target = new OfflineAudioContext(1,frames,32000); }
          catch (error) { free(); throw error; }
          now = 0;
        }
        var peakVoices = events.reduce(function (peak, note) {
          var active = events.filter(function (e) { return e[1] <= note[1] && note[1] < e[1]+e[2]; });
          return Math.max(peak,active.length);
        },1);
        events.forEach(function (e) {
          var scale = data.timeUnit === 'seconds' ? 1 : beat;
          var a = Math.max(start,e[1]*scale), b = Math.min(end,(e[1]+e[2])*scale);
          if (a >= b) return;
          var oscillator = target.createOscillator(), gain = target.createGain();
          if (e[4] !== undefined) {
            var families = ['sine','triangle','sine','triangle','triangle','triangle','sawtooth','sawtooth',
              'square','sine','square','triangle','sawtooth','square','triangle','sine'];
            oscillator.type = families[Math.floor(e[4]/8)];
          }
          oscillator.frequency.value = 440*Math.pow(2,(e[0]-69)/12);
          gain.gain.value = .2/peakVoices*(e[3] === undefined ? 1 : e[3]);
          oscillator.connect(gain).connect(target.destination);
          oscillator.start(now+a-start);
          oscillator.stop(now+b-start);
        });
        if (target !== context) {
          status.textContent = 'Preparing loop';
          var buffer = await target.startRendering();
          if (active !== context) { free(); return; }
          release = free;
          var repeat = context.createBufferSource();
          repeat.buffer = buffer;
          repeat.loop = true;
          repeat.connect(context.destination);
          repeat.start();
          status.textContent = 'Playing';
          return;
        }
      } else {
        var player = context.createBufferSource();
        player.buffer = context.createBuffer(1,data.samples.length,data.rate);
        player.buffer.copyToChannel(Float32Array.from(data.samples),0);
        var volume = context.createGain();
        volume.gain.value = .25;
        player.connect(volume).connect(context.destination);
        player.loop = loop.checked;
        player.loopStart = start;
        player.loopEnd = end;
        player.onended = function () { if (active === context) stop(); };
        if (player.loop) player.start(now,start);
        else player.start(now,start,end-start);
        status.textContent = 'Playing';
        return;
      }
      status.textContent = 'Playing';
      finished = setTimeout(stop, Math.max(250,(end-start)*1000+40));
    } catch (error) {
      if (free) free();
      if (active && active !== context) return;
      stop();
      status.textContent = 'Playback unavailable';
    }
  }
  var controls = node('div');
  var reset = button('Reset playback', function () {
    stop();
    from.value = 0;
    to.value = 100;
    loop.checked = false;
  });
  controls.append(button('Play',play),button('Stop',stop),reset,label,' Start % ',from,' End % ',to,status);
  root.append(controls);
}

export async function music(root, data) {
  if (data.kind === 'audio') {
    controls(root,data,null,await waveform(root,data));
    return 'Waveform and spectrogram';
  }
  check(!Object.hasOwn(data, 'timeUnit'));
  var parsedMidi = false;
  if (data.kind === 'midi' && Object.hasOwn(data,'smf')) {
    check(!Object.hasOwn(data,'events') && !Object.hasOwn(data,'bpm'));
    data = (await import('./specialised-midi.js')).parseMidi(data.smf);
    parsedMidi = true;
  }
  var beat = 60/number(data.bpm ?? 120,40,240);
  var events = data.events;
  if (data.kind === 'tab') events = tablature(root,data);
  if (data.kind === 'musicxml') {
    var parsed = (await import('./specialised-score.js')).score(root,data.xml);
    events = parsed.events;
  }
  var duration;
  if (parsedMidi) {
    duration = data.seconds;
    piano(root, data.roll, data.beats, true);
  } else if (parsed?.tempos) {
    piano(root,events,parsed.beats);
    var secondsAt = (await import('./specialised-midi.js')).beatClock(parsed.tempos, data.bpm ?? 120);
    duration = secondsAt(parsed.beats);
    events = events.map(function (event) {
      var onset = secondsAt(event[1]);
      return [event[0],onset,secondsAt(event[1]+event[2])-onset];
    });
    beat = 1;
  } else duration = piano(root,events,data.kind === 'tab' ? data.frets.length : parsed?.beats)*beat;
  controls(root,data,events,duration,beat);
  return data.kind === 'tab' ? 'Tablature' : data.kind === 'musicxml' ? 'MusicXML excerpt' : 'MIDI notes';
}
