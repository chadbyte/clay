import { entries } from './entries.js';

export var tasks = new Map();
entries.forEach(function (entry) {
  Object.entries(entry.jobs).forEach(function (pair) {
    if (tasks.has(pair[0]) || typeof pair[1] !== 'function') throw Error('Invalid calculation registration');
    tasks.set(pair[0], pair[1]);
  });
});
