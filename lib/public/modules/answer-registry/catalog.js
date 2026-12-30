import { entries } from './entries.js';
export { entries };
export { hostLimits, audioCharacters } from './descriptor.js';


export var languages = new Map();
entries.forEach(function (entry) {
  entry.languages.forEach(function (name) {
    if (languages.has(name)) throw new Error('Duplicate answer renderer');
    languages.set(name, entry);
  });
});

export function answerCapabilities() {
  return entries.map(function (entry) {
    var info = Object.assign({}, entry);
    delete info.load;
    delete info.jobs;
    if (!entry.lazy) delete info.filename;
    return JSON.parse(JSON.stringify(info));
  });
}
