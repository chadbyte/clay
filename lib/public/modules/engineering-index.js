import { circuit, timing } from './engineering-circuits.js';
import { gis, sky } from './engineering-space.js';
import { fits } from './engineering-fits.js';
import { check } from './engineering-utils.js';

export async function render(content, source) {
  check(source.length <= 100000);
  var spec = JSON.parse(source);
  content.classList.add('engineering-view');
  switch (spec.kind) {
    case 'timing': return timing(content, spec);
    case 'circuit': return circuit(content, spec);
    case 'gis': return gis(content, spec);
    case 'sky':
      if (spec.frame !== undefined) check(spec.frame === 'J2000');
      var title = sky(content, spec);
      if (spec.frame === 'J2000') (await import('./engineering-planets.js')).galactic(content, spec.objects);
      return title;
    case 'fits': return fits(content, spec);
    case 'planets': return (await import('./engineering-planets.js')).planets(content, spec);
    case 'cad':
    case 'crystal':
      return (await import('./engineering-solid.js')).solid(content, spec);
    default: throw new Error('Unknown engineering format');
  }
}
