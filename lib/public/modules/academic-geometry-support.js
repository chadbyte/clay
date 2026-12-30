export function cross(a, b) { return a[0] * b[1] - a[1] * b[0]; }
export function dot(a, b) { return a[0] * b[0] + a[1] * b[1]; }
export function supportDirection(line) {
  var v = line.axis.vector;
  return v && line.normal ? [v[1],-v[0]] : v;
}

export function integerRoot(n) {
  if (n < 2n) return n;
  var x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (;;) {
    var next = (x + n / x) / 2n;
    if (next >= x) return x;
    x = next;
  }
}

function gcd(a,b) {
  if (a < 0n) a = -a;
  while (b) {
    var remainder = a % b;
    a = b;
    b = remainder;
  }
  return a;
}

export function fraction(n,d) {
  var divisor = gcd(n,d);
  return [n / divisor,d / divisor];
}

// The radical axis has a rational point even when its two endpoints
// contain square roots. Keep it separate from user-visible points.
class AxisAnchor {
  constructor(x,y,scale) {
    var common = gcd(gcd(x < 0n ? -x : x, y < 0n ? -y : y),scale);
    this.grid = [x/common,y/common,scale/common];
    this.pair = [fraction(x,scale),fraction(y,scale)];
  }
}

// Use one common denominator for all parents before subtracting. Limit
// growth on chains of intersections rather than falling back to screen
// coordinates when the arithmetic exceeds the construction budget.
export function exactCoordinates(points, derived, radii = []) {
  var unit = 1n;
  for (var radius of radii) {
    if (!radius) continue;
    unit *= radius[1] / gcd(unit,radius[1]);
    if (unit >> 8192n) return null;
  }
  function decimal(value) {
    var parts = String(value).split('e');
    var digits = (parts[0].split('.')[1] || '').length - Number(parts[1] || 0);
    var n = BigInt(parts[0].replace('.', ''));
    return digits < 0 ? [n * 10n ** BigInt(-digits),1n] : [n,10n ** BigInt(digits)];
  }
  var coordinates = new Map();
  for (var point of points) {
    if (coordinates.has(point)) continue;
    var pair = point instanceof AxisAnchor ? point.pair : derived?.get(point);
    if (!pair) {
      var x = point.X(), y = point.Y();
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      pair = [decimal(x), decimal(y)];
    }
    for (var entry of pair) {
      if (!Array.isArray(entry)) return null;
      unit *= entry[1] / gcd(unit,entry[1]);
      if (unit >> 8192n) return null;
    }
    coordinates.set(point,pair);
  }
  coordinates.forEach(function (pair, point) {
    coordinates.set(point, pair.map(function (v) {
      return v[0] * (unit / v[1]);
    }));
  });
  function difference(end, start) {
    var a = coordinates.get(end), b = coordinates.get(start);
    return [a[0] - b[0], a[1] - b[1]];
  }
  return { coordinates, difference, unit };
}

// Rebuild from supplied decimal coordinates and construction identities.
// A derived point's displayed coordinates never establish incidence.
export function rebuildSupports(objects, elements, curves, exact, solve) {
  var lines = [], axes = [], circles = [], results = new Map();
  // Each point has its own homogeneous scale. Independent constructions
  // need no growing common denominator. Cross and dot zero tests are
  // invariant under the positive scales of the two vectors.
  var coordinates = new Map(), roots = new Map(), representatives = new Map();
  exact.coordinates.forEach(function (xy, point) {
    coordinates.set(point,[xy[0],xy[1],exact.unit]);
  });
  function difference(end, start) {
    var a = coordinates.get(end), b = start instanceof AxisAnchor ? start.grid : coordinates.get(start);
    return [a[0]*b[2] - b[0]*a[2], a[1]*b[2] - b[1]*a[2], a[2]*b[2]];
  }
  function register(point, pair, evidence) {
    if (evidence.existing) {
      var original = identity(evidence.existing);
      identities.set(point,original);
      if (coordinates.has(original)) coordinates.set(point,coordinates.get(original));
      return;
    }
    if (!evidence.exact) {
      if (!evidence.root || evidence.root.scale >> 8192n) return;
      // An irrational coordinate has a unique rational part and signed
      // square-root offset. Compare reduced fractions, never display values.
      var root = evidence.root;
      var key = [0,1].map(function (i) {
        var terms = [root,...(root.extra || [])].map(function (term) {
          var axis = term.axis[i];
          if (!axis) return '';
          var offset = fraction(axis*axis*term.square,root.scale*root.scale);
          return (axis < 0n ? '-' : '+') + offset.join('/');
        });
        return fraction(root.base[i],root.scale).join('/') + terms.sort().join('');
      }).join(',');
      if (representatives.has(key)) identities.set(point,representatives.get(key));
      else {
        representatives.set(key,point);
        roots.set(point,root);
      }
      return;
    }
    var [x,y] = pair;
    var scale = x[1] / gcd(x[1],y[1]) * y[1];
    if (scale >> 8192n) return;
    coordinates.set(point,[x[0]*(scale/x[1]),y[0]*(scale/y[1]),scale]);
    // A later rational crossing may also lie on earlier supports.
    lines.forEach(function (line) { includeLine(line,point); });
    circles.forEach(function (circle) { includeCircle(circle,point); });
  }
  function includeLine(line,point) {
    var vector = supportDirection(line);
    if (vector && (line.anchor || coordinates.has(line.origin)) &&
        !cross(vector,difference(point,line.anchor || line.origin))) line.points.add(point);
  }
  function includeCircle(circle,point) {
    if (!circle.squared || !coordinates.has(circle.origin)) return;
    var d = difference(point,circle.origin);
    if (dot(d,d)*circle.squared[1] === circle.squared[0]*d[2]**2n) circle.points.add(point);
  }
  // Only a solver returning an existing point establishes an alias.
  // Identities are local to this input snapshot. Every support, including
  // those defined before the alias, sees the same representative.
  var identities = new Map();
  function identity(point) { return identities.get(point) || point; }
  class Incidences extends Set {
    add(point) { return super.add(identity(point)); }
    has(point) { return super.has(identity(point)); }
  }
  function samePoint(a, b) {
    a = identity(a);
    b = identity(b);
    if (a === b) return true;
    if (!coordinates.has(a) || !coordinates.has(b)) return false;
    var d = difference(a,b);
    return !d[0] && !d[1];
  }

  // On a line perpendicular to the join of two centres, the difference
  // of squared distances to those centres is constant. Evaluate it at
  // any rational anchor H on that line, even if the actual point U is
  // irrational. DU² = AU² + DH² - AH².
  function squaredDistance(origin,end) {
    if (coordinates.has(end)) {
      var d = difference(end,origin);
      return fraction(dot(d,d),d[2]**2n);
    }
    var parents = circles.filter(function (prior) {
      return prior.squared && coordinates.has(prior.origin) && prior.points.has(end);
    });
    for (var prior of parents) {
      var join = difference(origin,prior.origin);
      if (!dot(join,join)) return prior.squared;
      var anchor = null;
      for (var line of lines) {
        if (!line.points.has(end)) continue;
        var axis = supportDirection(line);
        if (!axis || dot(axis,join)) continue;
        anchor = line.anchor || (coordinates.has(line.origin) && line.origin);
        if (anchor) break;
      }
      // A pair of circles already defines a radical axis, even when
      // the construction never explicitly joins their two crossings.
      if (!anchor) {
        for (var other of parents) {
          if (other === prior || cross(join,difference(other.origin,prior.origin))) continue;
          anchor = radicalAnchor(prior,other);
          if (anchor) break;
        }
      }
      if (!anchor) continue;
      var a = difference(prior.origin,anchor), b = difference(origin,anchor);
      var [n,m] = prior.squared;
      var u = a[2]**2n, v = b[2]**2n;
      var result = fraction(n*u*v + m*(dot(b,b)*u - dot(a,a)*v),m*u*v);
      if (!(result[1] >> 8192n)) return result;
    }
  }

  // Keep P = (base + axis sqrt(square)) / scale for intersections
  // with rational parents. Squaring P-Q leaves at most three radical
  // terms. Return a fraction only if each irrational contribution cancels.
  function expression(point) {
    var xy = point instanceof AxisAnchor ? point.grid : coordinates.get(point);
    if (xy) return {base:xy,axis:[0n,0n],square:0n,scale:xy[2]};
    return roots.get(identity(point));
  }

  function rootDistance(a,b) {
    var p = expression(a), q = expression(b);
    if (!p || !q || p.extra || q.extra) return;
    var base = [0,1].map(function (i) { return p.base[i]*q.scale - q.base[i]*p.scale; });
    var u = p.axis.map(function (x) { return x*q.scale; });
    var v = q.axis.map(function (x) { return -x*p.scale; });
    var n = dot(base,base) + dot(u,u)*p.square + dot(v,v)*q.square;
    var x = dot(base,u), y = dot(base,v), z = dot(u,v);
    if (!p.square || !q.square) {
      if (x || y) return;
    } else if (x || y || z) {
      var product = p.square*q.square;
      var root = integerRoot(product);
      if (root*root !== product || x*p.square + y*root !== 0n) return;
      n += 2n*z*root;
    }
    var result = fraction(n,(p.scale*q.scale)**2n);
    if (!(result[1] >> 8192n)) return result;
  }

  // A length belongs to either endpoint. When both are constructed,
  // a common centre and perpendicular radii prove the hypotenuse even
  // if neither endpoint has rational Cartesian coordinates.
  function squaredLength(a,b) {
    if (samePoint(a,b)) return [0n,1n];
    for (var prior of circles) {
      if (!prior.squared) continue;
      if ((samePoint(prior.origin,a) && prior.points.has(b)) ||
          (samePoint(prior.origin,b) && prior.points.has(a))) return prior.squared;
    }
    if (roots.has(identity(a)) || roots.has(identity(b))) {
      var length = rootDistance(a,b);
      if (length) return length;
    }
    if (coordinates.has(a)) return squaredDistance(a,b);
    if (coordinates.has(b)) return squaredDistance(b,a);
    for (var first of circles) {
      if (!first.squared || !first.points.has(a)) continue;
      for (var second of circles) {
        if (!second.squared || !second.points.has(b) ||
            !samePoint(first.origin,second.origin)) continue;
        var centre = first.origin;
        var right = lines.some(function (u) {
          return u.points.has(centre) && u.points.has(a) && lines.some(function (v) {
            return u.axis === v.axis && u.normal !== v.normal &&
              v.points.has(centre) && v.points.has(b);
          });
        });
        if (right) {
          var [n,m] = first.squared, [p,q] = second.squared;
          var sum = fraction(n*q + p*m,m*q);
          if (!(sum[1] >> 8192n)) return sum;
        }
      }
    }
  }

  // A parallel support through the centre fixes the normal component
  // of its offset. The along-line component still locates the crossing.
  function parallelAnchor(circle,line) {
    if (coordinates.has(circle.origin) || !line.axis.vector) return;
    for (var support of lines) {
      if (support.axis !== line.axis || support.normal !== line.normal ||
          !support.points.has(circle.origin)) continue;
      if (support.anchor) return support.anchor;
      for (var point of support.points) {
        if (coordinates.has(point)) return point;
      }
    }
  }

  function circleSupport(circle) {
    circle.squared = squaredLength(circle.origin,circle.b);
    var same = circles.find(function (prior) {
      return samePoint(prior.origin,circle.origin) && (prior.points.has(circle.b) ||
        (prior.squared && circle.squared && prior.squared[0] === circle.squared[0] &&
          prior.squared[1] === circle.squared[1]));
    });
    circle.support = same || circle;
    if (same) {
      circle.squared = same.squared;
      circle.points = same.points;
      circle.points.add(circle.b);
      return;
    }
    circles.push(circle);
    circle.points = new Incidences([circle.b]);
    coordinates.forEach(function (_,point) { includeCircle(circle,point); });
  }

  // For centres A and B, the equal-power point on AB is A + t(B-A),
  // where 2t = 1 + (rA² - rB²)/|B-A|². All three squared lengths
  // keep their own homogeneous denominators until the last division.
  function radicalAnchor(first,second) {
    var a = coordinates.get(first.origin);
    if (!a || !coordinates.has(second.origin) || !first.squared || !second.squared) return;
    var d = difference(second.origin,first.origin);
    var [u,m1] = first.squared, [v,m2] = second.squared;
    var delta = u*m2 - v*m1;
    var base = dot(d,d)*m1*m2;
    if (!base) return;
    var [n,m] = fraction(base + delta*d[2]**2n,2n*base*d[2]);
    return new AxisAnchor(a[0]*m + d[0]*n*a[2],a[1]*m + d[1]*n*a[2],a[2]*m);
  }

  // Subtracting the two circle equations eliminates the quadratic terms.
  // The common chord is normal to the join of their centres even when
  // neither endpoint has rational coordinates. Register the join so a
  // later radius can reuse it regardless of construction order.
  function chordNormal(line) {
    var a = line.a, b = line.b;
    if (samePoint(a,b)) return;
    var first;
    for (var circle of circles) {
      if (!circle.points.has(a) || !circle.points.has(b)) continue;
      if (!first) { first = circle; continue; }
      if (samePoint(first.origin,circle.origin)) continue;
      var centres = {origin:first.origin,a:first.origin,b:circle.origin};
      lineSupport(centres,true);
      line.anchor = radicalAnchor(first,circle);
      return centres;
    }
  }

  function lineSupport(line, implied) {
    line.anchor = null;
    var same = lines.find(function (prior) {
      if (line.base) return prior.axis === line.base.axis &&
        prior.normal !== line.base.normal && prior.points.has(line.origin);
      return prior.points.has(line.a) && prior.points.has(line.b);
    });
    line.points = same ? same.points : new Incidences();
    line.points.add(line.origin);
    if (!line.base) line.points.add(line.b);
    // Parallel supports share a direction, never their incident points.
    // Compare exact rational vectors independently of their scale. Rebuilt
    // supports inherit that classification, including after a quarter turn.
    if (same) {
      line.anchor = same.anchor;
      line.axis = same.axis;
      line.normal = same.normal;
      return;
    }
    // Keep a direction proof separate from the actual parents. A chord
    // may be a segment and still needs both endpoints for bounds checks.
    var normalTo = line.base || (!implied && chordNormal(line));
    lines.push(line);
    line.axis = normalTo ? normalTo.axis : {};
    line.normal = normalTo ? !normalTo.normal : false;
    if (!normalTo) {
      if (!coordinates.has(line.a) || !coordinates.has(line.b)) return;
      var direction = difference(line.b,line.a);
      if (!direction[0] && !direction[1]) return;
      var axis = axes.find(function (candidate) {
        return !cross(candidate.vector,direction) || !dot(candidate.vector,direction);
      });
      if (axis) {
        line.axis = axis;
        line.normal = !dot(axis.vector,direction);
      } else {
        line.axis.vector = direction.slice(0,2);
        axes.push(line.axis);
      }
    }
    coordinates.forEach(function (_,point) { includeLine(line,point); });
  }

  // A radius perpendicular to the line at a known common point proves
  // tangency. Rebuilt lines and nested perpendiculars share the same axis.
  function tangent(circle, line) {
    for (var radius of lines) {
      if (radius.axis !== line.axis || radius.normal === line.normal ||
          !radius.points.has(circle.origin)) continue;
      for (var point of radius.points) {
        if (line.points.has(point) && circle.points.has(point)) return point;
      }
    }
  }

  // When the chord rotates away from tangency, keep the original radius
  // direction for reflection instead of subtracting rounded endpoints.
  function chordRadius(circle, line) {
    if (!line.base || !line.axis.vector || !circle.points.has(line.origin)) return;
    var radius = lines.find(function (candidate) {
      return candidate.axis.vector && candidate.points.has(circle.origin) &&
        candidate.points.has(line.origin);
    });
    if (radius) return supportDirection(radius);
  }

  for (var o of objects) {
    var curve = curves[o.id];
    if (curve) {
      if (curve.circle) circleSupport(curve);
      else lineSupport(curve);
    } else if (o.type === 'intersection') {
      var first = curves[o.first], second = curves[o.second];
      if (!first || !second) break;
      // Resolve before registering the new point. Later constructions
      // cannot serve as proof of an earlier result.
      var circle = first.circle ? first : second;
      var line = first.circle ? second : first;
      var shared = Array.from(first.points).filter(function (point) {
        return second.points.has(point);
      });
      var contact = null, radial = null;
      if (first.circle && second.circle) {
        // At a common point on the line of centres both radii have
        // the same support, so the two intersection branches coincide.
        contact = shared.find(function (point) {
          return lines.some(function (axis) {
            return axis.points.has(first.origin) && axis.points.has(second.origin) &&
              axis.points.has(point);
          });
        });
      } else if (circle.circle) {
        contact = tangent(circle,line);
        if (!contact) radial = chordRadius(circle,line);
      }
      var point = elements[o.id];
      var rational = [first,second].every(function (parent) {
        if (parent.anchor) return true;
        if (parent.circle) return parent.squared && coordinates.has(parent.origin);
        return coordinates.has(parent.origin) && coordinates.has(parent.a) && coordinates.has(parent.b);
      }) && shared.every(function (member) { return coordinates.has(member); });
      var evidence = {contact, radial, shared, expression, exact:rational};
      if (first.circle && second.circle) {
        evidence.centresSquared = squaredLength(first.origin,second.origin);
      }
      if (circle.circle && !line.circle) evidence.parallel = parallelAnchor(circle,line);
      var pair = solve(first,second,o.index,evidence,point);
      results.set(o,pair);
      if (!point) break;
      if (!pair.every(Array.isArray)) continue;
      register(point,pair,evidence);
      if (evidence.onAxis) {
        var join = {origin:first.origin,a:first.origin,b:second.origin};
        lineSupport(join,true);
        join.points.add(point);
      }
      first.points.add(point);
      second.points.add(point);
    }
  }
  return {results,expression};
}
