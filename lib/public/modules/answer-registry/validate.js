// Validate the common envelope before loading a renderer. Its own parser
// remains authoritative for field types, domain limits and allowed operations.
export function validateSource(source, schema, limits, version) {
  if (typeof source !== 'string' || !source.trim() || source.length > (limits.audioCharacters || limits.characters)) throw Error('Invalid response size');
  if (schema.format !== 'json') return source;
  var data = JSON.parse(source);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Expected response object');
  if (source.length > limits.characters && data?.kind !== 'audio') throw Error('Invalid response size');
  var count = 0;
  function visit(value, depth) {
    if (++count > limits.values || depth > limits.depth) throw Error('Response too complex');
    if (typeof value === 'number' && !Number.isFinite(value)) throw Error('Invalid number');
    if (value && typeof value === 'object') {
      for (var key of Object.keys(value)) visit(value[key], depth + 1);
    }
  }
  visit(data, 0);
  if (schema.required && schema.required.some(function (key) { return !Object.hasOwn(data, key); })) throw Error('Missing response field');
  if (schema.kinds && !schema.kinds.includes(data.kind)) throw Error('Unsupported response kind');
  if (Object.hasOwn(data, 'rendererVersion')) {
    if (data.rendererVersion !== version) throw Error('Unsupported response version');
    // Legacy strict parsers such as Vega-Lite do not accept envelope fields.
    // Keep original numeric tokens for the JSON explorer.
    if (limits.jsonNodes && data.kind === 'json') return source;
    delete data.rendererVersion;
    return JSON.stringify(data);
  }
  return source;
}
