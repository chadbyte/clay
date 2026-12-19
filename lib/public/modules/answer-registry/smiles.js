// Structural limits shared by catalogue validation and the drawing adapter.
// Chemical grammar and ring topology remain the drawing adapter's responsibility.
var characters = /^[A-Za-z0-9@+\-#=()[\]/\\%]+$/;
var limits = Object.freeze({characters: 160, atoms: 64, digits: 16});

export var smilesSchema = Object.freeze({
  type: 'string',
  format: 'connected-smiles',
  trim: true,
  minLength: 1,
  maxTrimmedLength: limits.characters,
  pattern: '^\\s*' + characters.source.slice(1, -1) + '\\s*$',
  connected: true,
  maxAtoms: limits.atoms,
  atomPattern: '[A-Zbcnops]',
  maxDigits: limits.digits,
  digitPattern: '[0-9]'
});

export function validateSmiles(source, bounds = limits) {
  if (typeof source !== 'string') throw Error('Unsupported structure');
  var text = source.trim();
  if (text.length > bounds.characters || !characters.test(text) ||
      (text.match(/[A-Zbcnops]/g) || []).length > bounds.atoms ||
      (text.match(/[0-9]/g) || []).length > bounds.digits) {
    throw Error('Unsupported structure');
  }
  return text;
}
