import {checkBox, contains, coordinates, distance2, lowerBound2, overlaps} from './geometry.js';

function validate(index, q) {
  const d = index.dimensions;
  if (index.kind === 'rtree') {
    if (q.type === 'contains') return coordinates(q.center, 2);
    if (q.type === 'overlap') return checkBox(q.bounds, 2);
    throw new Error('Use contains or overlap with an R-tree');
  }
  if (q.type === 'range') return checkBox(q.bounds, d);
  if (!['radius', 'knn'].includes(q.type)) throw new Error('Use knn, radius or range with points');
  coordinates(q.center, d);
  if (q.type === 'radius') {
    coordinates([q.radius], 1);
    if (q.radius < 0) throw new Error('Radius must be nonnegative');
  } else if (!Number.isSafeInteger(q.k) || q.k < 0) {
    throw new Error('k must be a nonnegative integer');
  }
}

function order(a, b) {
  return a.d2 - b.d2 || a.id - b.id;
}

// The worst current candidate lives at the root. A tied lower bound cannot
// prune a subtree because it may still contain an earlier input ID.
function offer(heap, k, candidate) {
  if (heap.length < k) {
    let pos = heap.length;
    while (pos) {
      const parent = (pos - 1) >> 1;
      if (order(heap[parent], candidate) >= 0) break;
      heap[pos] = heap[parent];
      pos = parent;
    }
    heap[pos] = candidate;
  } else if (order(candidate, heap[0]) < 0) {
    let pos = 0;
    while (2 * pos + 1 < k) {
      let next = 2 * pos + 1;
      if (next + 1 < k && order(heap[next + 1], heap[next]) > 0) next++;
      if (order(heap[next], candidate) <= 0) break;
      heap[pos] = heap[next];
      pos = next;
    }
    heap[pos] = candidate;
  }
}

export function search(index, q) {
  validate(index, q);
  const ranked = q.type === 'knn' || q.type === 'radius';
  // When every point is requested, no branch can be pruned. Collect once
  // and sort the final results without maintaining a second heap order.
  const allNeighbors = q.type === 'knn' && q.k >= index.data.length;
  const hits = [];
  let visited = 0, tested = 0;
  function outside(d2) {
    // Compare in the same units as the reported distance. Squaring a radius
    // like sqrt(13) rounds down and can prune a point on the closed boundary.
    if (q.type === 'radius') return Math.sqrt(d2) > q.radius;
    return q.k === 0 || (hits.length === q.k && d2 > hits[0].d2);
  }
  function visit(node) {
    visited++;
    for (const id of node.ids) {
      tested++;
      const row = index.data[id];
      if (ranked) {
        const d2 = distance2(row, q.center);
        if (!allNeighbors && outside(d2)) continue;
        if (q.type === 'knn' && !allNeighbors) offer(hits, q.k, {id, d2});
        else hits.push({id, d2});
      } else if (q.type === 'range' ? contains(q.bounds, row) :
        q.type === 'contains' ? contains(row, q.center) : overlaps(q.bounds, row)) {
        hits.push({id});
      }
    }
    if (!node.children.length) return;
    if (allNeighbors) {
      for (const child of node.children) visit(child);
    } else if (ranked) {
      const pending = node.children.map(child => ({child, bound: lowerBound2(child.bounds, q.center)}));
      pending.sort((a, b) => a.bound - b.bound);
      for (const {child, bound} of pending) {
        if (outside(bound)) break;
        visit(child);
      }
    } else {
      for (const child of node.children) if (intersects(child)) visit(child);
    }
  }
  function intersects(node) {
    if (ranked) return !outside(lowerBound2(node.bounds, q.center));
    if (q.type === 'contains') return contains(node.bounds, q.center);
    return overlaps(node.bounds, q.bounds);
  }
  if (index.root && intersects(index.root)) visit(index.root);
  hits.sort(ranked ? order : (a, b) => a.id - b.id);
  if (ranked) for (const hit of hits) hit.distance = Math.sqrt(hit.d2);
  const {nodes, depth} = index;
  return {hits, stats: {
    depth, nodes, visited, tested, total: index.data.length,
    prunedPercent: nodes ? 100 * (nodes - visited) / nodes : 0
  }};
}

// Independent O(N) oracle. For k-NN, verify the size and test every row
// against the last (distance, ID) pair. No second tree or full sort needed.
export function verifyLinear(index, q, hits) {
  const {data, dimensions: d} = index;
  const ranked = q.type === 'knn' || q.type === 'radius';
  if (q.type === 'knn' && hits.length !== Math.min(q.k, data.length)) return false;
  if (q.type === 'knn' && q.k === 0) return true;
  const matched = new Array(data.length);
  let previous = null;
  for (const hit of hits) {
    if (!Number.isInteger(hit.id) || hit.id < 0 || hit.id >= data.length || matched[hit.id]) return false;
    if (previous && (ranked ? order(previous, hit) : previous.id - hit.id) >= 0) return false;
    matched[hit.id] = hit;
    previous = hit;
  }
  const last = previous;
  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    let expected = true;
    if (ranked) {
      let sum = 0;
      for (let j = 0; j < d; j++) sum += (row[j] - q.center[j]) ** 2;
      const hit = matched[i];
      if (hit && (sum !== hit.d2 || hit.distance !== Math.sqrt(sum))) return false;
      expected = q.type === 'radius' ? Math.sqrt(sum) <= q.radius :
        sum < last.d2 || (sum === last.d2 && i <= last.id);
    } else {
      for (let j = 0; j < d; j++) {
        const lo = row[j];
        const hi = q.type === 'range' ? row[j] : row[j + d];
        const min = q.type === 'contains' ? q.center[j] : q.bounds[j];
        const max = q.type === 'contains' ? q.center[j] : q.bounds[j + d];
        if (lo > max || hi < min) expected = false;
      }
    }
    if (!!matched[i] !== expected) return false;
  }
  return true;
}

export function verifiedSearch(index, q) {
  const result = search(index, q);
  if (!verifyLinear(index, q, result.hits)) throw new Error('Linear verification failed');
  return {...result, verified: true};
}
