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

function dataTable(root, title, description, columns, rows, rowHeaders) {
  var details = node('details'), scroll = node('div'), table = node('table');
  var head = node('thead'), headers = node('tr'), body = node('tbody');
  scroll.className = 'answer-table';
  scroll.tabIndex = 0;
  table.setAttribute('aria-label',title);
  columns.forEach(function (label) {
    var th = node('th',label);
    th.scope = 'col';
    headers.appendChild(th);
  });
  head.appendChild(headers);
  rows.forEach(function (values) {
    var tr = node('tr');
    values.forEach(function (v,index) {
      var heading = rowHeaders && index === 0;
      var cell = node(heading ? 'th' : 'td',v);
      if (heading) cell.scope = 'row';
      tr.appendChild(cell);
    });
    body.appendChild(tr);
  });
  table.append(head,body);
  scroll.appendChild(table);
  details.append(node('summary',title),node('p',description),scroll);
  root.appendChild(details);
}

function noteTiming(root, roll, playback, scale, duration, notationData) {
  var rests = notationData?.rests.join('. ');
  if (!roll.length) {
    if (rests) {
      var details = node('details');
      details.append(node('summary','Rest timing'),node('p',rests));
      root.appendChild(details);
    }
    return;
  }
  var columns = ['MIDI note','Start (beats)','Duration (beats)','Start (s)','Duration (s)'];
  if (notationData) columns.unshift('Written pitch');
  var rows = roll.map(function (note,i) {
    var row = [note[0],note[1],note[2],playback[i][1]*scale,playback[i][2]*scale];
    if (notationData) row.unshift(notationData.pitches.get(note));
    return row;
  });
  var start = notationData ? 2 : 1;
  rows.sort(function (a,b) { return a[start]-b[start]; });
  dataTable(root,'Note timing','Times start at the beginning of the piece. Total duration is ' + duration +
    ' s, including rests. Middle C is MIDI note 60.' + (rests ? ' ' + rests + '.' : ''),
    columns,rows,!!notationData);
}

function spectrumTable(root, samples, spectrum) {
  var rows = spectrum.powers.map(function (bins,i) {
    var start = Math.ceil(i*samples.length/spectrum.columns);
    var end = Math.ceil((i+1)*samples.length/spectrum.columns);
    var low = Infinity, high = -Infinity;
    for (var j=start; j<end; j++) {
      low = Math.min(low,samples[j]);
      high = Math.max(high,samples[j]);
    }
    var peak = Math.max(...bins);
    var frequency = peak ? bins.indexOf(peak)*spectrum.rate/64 : 'None';
    function ms(index) { return Number((index*1000/spectrum.rate).toFixed(4)); }
    function compact(value) { return typeof value === 'number' ? Number(value.toPrecision(10)) : value; }
    return [ms(start) + '–' + ms(end),low,high,compact(frequency),compact(peak)];
  });
  dataTable(root,'Waveform and spectrum',
    'Each interval shows the sample range and strongest frequency bin. Overlapping windows include nearby samples. Magnitude is relative, in linear units.',
    ['Time (ms)','Minimum','Maximum','Peak bin (Hz)','Magnitude'],rows);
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
  var peak = spectrum.peak ? 'Peak bin ' + spectrum.frequency + ' Hz' : 'Silence';
  root.append(node('small','0–' + rate/2 + ' Hz · ' + peak + ' · ' + spectrum.sampleCount + ' samples'));
  spectrumTable(root,samples,spectrum);
  return samples.length/rate;
}

function controls(root, data, events, duration, beat) {
  var context, observer, finished, release;
  var started = 0, length = duration;
  var progress = node('progress'), time = node('span');
  progress.setAttribute('aria-label','Playback progress');
  function clock(value) { return Math.floor(value/60) + ':' + String(Math.floor(value%60)).padStart(2,'0'); }
  function display(value) {
    progress.max = length || 1;
    progress.value = value;
    var text = clock(value) + ' / ' + clock(length);
    if (time.textContent !== text) time.textContent = text;
  }
  function ticking() {
    clearInterval(finished);
    finished = setInterval(function () {
      if (!context) return;
      var elapsed = Math.max(0,context.currentTime-started);
      display(loop.checked ? elapsed%length : Math.min(length,elapsed));
      if (!loop.checked && elapsed >= length) stop();
    },250);
  }
  function playing() {
    started = context.currentTime;
    pause.disabled = false;
    status.textContent = 'Playing';
    ticking();
  }
  var status = node('output');
  function stop() {
    clearInterval(finished);
    pause.disabled = true;
    pause.textContent = 'Pause';
    display(0);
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
  function trim() {
    length = Math.max(0,(to.valueAsNumber-from.valueAsNumber)*duration/100);
    fromValue.textContent = from.value + '%';
    toValue.textContent = to.value + '%';
    stop();
  }
  var from = range('Start percentage',99,0,trim);
  var to = range('End percentage',100,100,trim);
  var fromValue = node('span'), toValue = node('span');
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
          playing();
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
        playing();
        return;
      }
      playing();
    } catch (error) {
      if (free) free();
      if (active && active !== context) return;
      stop();
      status.textContent = 'Playback unavailable';
    }
  }
  var controls = node('div'), transport = node('div'), timeline = node('div'), trims = node('div');
  controls.className = 'answer-player';
  transport.className = 'answer-transport';
  timeline.className = 'answer-progress';
  trims.className = 'answer-trims';
  var pause = button('Pause',async function () {
    var active = context;
    if (!active) return;
    pause.disabled = true;
    try {
      if (active.state === 'suspended') {
        await active.resume();
        if (active !== context) return;
        pause.textContent = 'Pause';
        status.textContent = 'Playing';
        ticking();
      } else {
        await active.suspend();
        if (active !== context) return;
        clearInterval(finished);
        pause.textContent = 'Resume';
        status.textContent = 'Paused';
      }
      pause.disabled = false;
    } catch (error) { if (active === context) stop(); }
  });
  var reset = button('Reset playback', function () {
    stop();
    from.value = 0;
    to.value = 100;
    loop.checked = false;
    trim();
  });
  reset.title = 'Reset playback';
  var startLabel = node('label','Start'), endLabel = node('label','End');
  startLabel.append(from,fromValue);
  endLabel.append(to,toValue);
  trims.append(startLabel,endLabel);
  transport.append(button('Play',play),pause,button('Stop',stop),label,reset);
  timeline.append(progress,time);
  controls.append(transport,timeline,trims,status);
  trim();
  status.textContent = '';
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
  var initialBpm = number(data.bpm ?? 120,40,240);
  var beat = 60/initialBpm;
  var events = data.events;
  if (data.kind === 'tab') events = tablature(root,data);
  if (data.kind === 'musicxml') {
    var notationData = {pitches:new Map(), rests:[]};
    var parsed = (await import('./specialised-score.js')).score(root,data.xml,notationData,initialBpm);
    events = parsed.events;
  }
  var roll = parsedMidi ? data.roll : events;
  var duration;
  if (parsedMidi) {
    duration = data.seconds;
    piano(root, data.roll, data.beats, true);
  } else if (parsed?.tempos) {
    piano(root,events,parsed.beats);
    var secondsAt = (await import('./specialised-midi.js')).beatClock(parsed.tempos, initialBpm);
    duration = secondsAt(parsed.beats);
    events = events.map(function (event) {
      var onset = secondsAt(event[1]);
      return [event[0],onset,secondsAt(event[1]+event[2])-onset];
    });
    beat = 1;
  } else duration = piano(root,events,data.kind === 'tab' ? data.frets.length : parsed?.beats)*beat;
  noteTiming(root,roll,events,parsedMidi ? 1 : beat,duration,notationData);
  controls(root,data,events,duration,beat);
  return data.kind === 'tab' ? 'Tablature' : data.kind === 'musicxml' ? 'MusicXML excerpt' : 'MIDI notes';
}
