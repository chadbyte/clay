import { hostLimits } from './descriptor.js';
import { entries } from './entries.js';

export var tasks = new Map();
entries.forEach(function (entry) {
  Object.entries(entry.jobs).forEach(function (pair) {
    var config = typeof pair[1] === 'function' ? { run: pair[1] } : pair[1];
    var job = Object.assign({ characters: hostLimits.characters, peak: hostLimits.resultBytes }, config);
    if (tasks.has(pair[0]) || typeof job.run !== 'function' ||
        !Number.isSafeInteger(job.characters) || job.characters <= 0 ||
        !Number.isSafeInteger(job.peak) || job.peak <= 0 ||
        (job.transfer || job.measure) && (typeof job.transfer !== 'function' || typeof job.measure !== 'function')) throw Error('Invalid calculation registration');
    tasks.set(pair[0], Object.freeze(job));
  });
});
