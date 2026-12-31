// Flat boxes store all lower coordinates, followed by all upper coordinates.
export function coordinates(values, size) {
  if (!Array.isArray(values) || values.length !== size) throw new Error('Expected ' + size + ' coordinates');
  for (const value of values) {
    if (!Number.isFinite(value) || Math.abs(value) > 1e9 || (value !== 0 && Math.abs(value) < 1e-100)) {
      throw new Error('Use finite coordinates with magnitude 0 or 1e-100 to 1e9');
    }
  }
}

export function checkBox(box, d) {
  coordinates(box, 2 * d);
  for (let i = 0; i < d; i++) {
    if (box[i] > box[d + i]) throw new Error('Box minima must not exceed maxima');
  }
}

export function contains(box, p) {
  for (let i = 0; i < p.length; i++) {
    if (p[i] < box[i] || p[i] > box[i + p.length]) return false;
  }
  return true;
}

export function overlaps(a, b) {
  const d = a.length / 2;
  for (let i = 0; i < d; i++) {
    if (a[i + d] < b[i] || b[i + d] < a[i]) return false;
  }
  return true;
}

export function distance2(p, q) {
  let sum = 0;
  for (let i = 0; i < p.length; i++) {
    const diff = p[i] - q[i];
    sum += diff * diff;
  }
  return sum;
}

export function lowerBound2(box, p) {
  let sum = 0;
  for (let i = 0; i < p.length; i++) {
    const delta = Math.max(0, box[i] - p[i], p[i] - box[i + p.length]);
    sum += delta * delta;
  }
  return sum;
}

export function union(a, b) {
  const d = a.length / 2;
  for (let i = 0; i < d; i++) {
    a[i] = Math.min(a[i], b[i]);
    a[i + d] = Math.max(a[i + d], b[i + d]);
  }
  return a;
}
