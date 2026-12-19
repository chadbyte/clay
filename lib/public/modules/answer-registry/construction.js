var types = new Set(['point', 'freePoint', 'line', 'segment', 'circle', 'intersection', 'perpendicular', 'measurement']);

export function parents(o) {
  if (o.type === 'segment' || o.type === 'line') return o.points;
  if (o.type === 'circle') return [o.center, o.through];
  if (o.type === 'perpendicular') return [o.point, o.line];
  if (o.type === 'measurement' && o.points) return o.points;
  if (o.type === 'intersection' || o.type === 'measurement') return [o.first, o.second];
  return [];
}

export function constructionIds(spec) {
  if (!spec || !Array.isArray(spec.objects) || !spec.objects.length || spec.objects.length > 80) throw Error('Invalid geometry');
  var ids = new Map();
  spec.objects.forEach(function (o) {
    if (!o || typeof o.id !== 'string' || !/^[A-Za-z][A-Za-z0-9]{0,29}$/.test(o.id) || ids.has(o.id) || !types.has(o.type)) throw Error('Invalid geometry object');
    if (o.label !== undefined && (typeof o.label !== 'string' || !/^[A-Za-z0-9]{1,20}$/.test(o.label))) throw Error('Invalid geometry label');
    var refs = parents(o);
    if (o.type === 'segment' || o.type === 'line') {
      if (!Array.isArray(refs) || refs.length !== 2 || refs.some(function (id) { return !ids.has(id) || !['point', 'freePoint', 'intersection'].includes(ids.get(id)); })) throw Error('Invalid line parents');
    } else if (o.type === 'circle') {
      if (!refs.every(function (id) { return ids.has(id) && ['point', 'freePoint', 'intersection'].includes(ids.get(id)); })) throw Error('Invalid circle parents');
    } else if (o.type === 'intersection') {
      if (!refs.every(function (id) { return ids.has(id) && ['line', 'segment', 'circle', 'perpendicular'].includes(ids.get(id)); })) throw Error('Invalid intersection parents');
      if (o.index !== undefined && o.index !== 0 && o.index !== 1) throw Error('Invalid intersection branch');
    } else if (o.type === 'perpendicular') {
      if (!ids.has(o.point) || !['point', 'freePoint', 'intersection'].includes(ids.get(o.point)) || !ids.has(o.line) || !['line', 'segment', 'perpendicular'].includes(ids.get(o.line))) throw Error('Invalid perpendicular parents');
    } else if (o.type === 'measurement') {
      if (Object.hasOwn(o,'points') && (Object.hasOwn(o,'first') || Object.hasOwn(o,'second'))) throw Error('Conflicting measurement parents');
      var measure = o.measure === undefined ? 'distance' : o.measure;
      var measurePoints = o.points || (measure === 'distance' ? [o.first, o.second] : null);
      var required = ['point', 'freePoint', 'intersection'];
      if (!['distance', 'angle', 'area'].includes(measure) || !Array.isArray(measurePoints) || (measure === 'distance' && measurePoints.length !== 2) || (measure === 'angle' && measurePoints.length !== 3) || (measure === 'area' && (measurePoints.length < 3 || measurePoints.length > 20)) || measurePoints.some(function (id) { return !ids.has(id) || !required.includes(ids.get(id)); })) throw Error('Invalid measurement parents');
    }
    if ((o.type === 'point' || o.type === 'freePoint') && (![o.x, o.y].every(function (n) { return Number.isFinite(n) && n >= -100 && n <= 100; }))) throw Error('Invalid point');
    ids.set(o.id, o.type);
  });
  return ids;
}
