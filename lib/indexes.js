import {checkBox, coordinates, union} from './geometry.js';

// Keep one sorted order per axis. Partitioning each order by the same pivot
// (including its ID) preserves balance even on duplicate split coordinates.
function kdTree(data, d) {
  function build(orders, depth) {
    const axis = depth % d, ids = orders[axis];
    const mid = ids.length >> 1, pivot = ids[mid], point = data[pivot];
    const bounds = point.concat(point);
    const node = {bounds, axis, ids: [pivot], children: []};
    if (ids.length === 1) return node;
    const left = [], right = [];
    for (let j = 0; j < d; j++) {
      // The split axis is already sorted by coordinate and then ID.
      if (j === axis) {
        left.push(ids.slice(0, mid));
        right.push(ids.slice(mid + 1));
        continue;
      }
      const low = [], high = [];
      for (const id of orders[j]) {
        if (id === pivot) continue;
        const cmp = data[id][axis] - point[axis] || id - pivot;
        (cmp < 0 ? low : high).push(id);
      }
      left.push(low);
      right.push(high);
    }
    for (const side of [left, right]) {
      if (!side[0].length) continue;
      const child = build(side, depth + 1);
      node.children.push(child);
      union(bounds, child.bounds);
    }
    return node;
  }
  const orders = Array.from({length: d}, (_, axis) =>
    data.map((_, i) => i).sort((a, b) => data[a][axis] - data[b][axis] || a - b));
  return build(orders, 0);
}

export const QUADRANTS = ['NW', 'NE', 'SW', 'SE'];

function quadTree(data, capacity, maxDepth) {
  const root = data[0].concat(data[0]);
  for (const [x, y] of data) union(root, [x, y, x, y]);
  const side = Math.max(root[2] - root[0], root[3] - root[1]);
  // A rounded sum must never exclude a point on the far edge.
  root[2] = Math.max(root[2], root[0] + side);
  root[3] = Math.max(root[3], root[1] + side);

  function split(bounds, ids, level, quadrant) {
    const node = {bounds, ids, quadrant, children: []};
    if (ids.length <= capacity || level === maxDepth) return node;
    const first = data[ids[0]];
    if (ids.every(id => data[id][0] === first[0] && data[id][1] === first[1])) return node;
    const [x0, y0, x1, y1] = bounds;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    if ((mx === x0 || mx === x1) && (my === y0 || my === y1)) return node;
    const groups = [[], [], [], []];
    for (const id of ids) {
      const [x, y] = data[id];
      groups[(y < my ? 2 : 0) + (x >= mx ? 1 : 0)].push(id);
    }
    node.ids = [];
    node.mid = [mx, my];
    for (let i = 0; i < 4; i++) {
      if (!groups[i].length) continue;
      const east = i % 2, north = i < 2;
      const region = [east ? mx : x0, north ? my : y0, east ? x1 : mx, north ? y1 : my];
      node.children.push(split(region, groups[i], level + 1, QUADRANTS[i]));
    }
    return node;
  }
  return split(root, data.map((_, i) => i), 0, null);
}

// Sort-Tile-Recursive (STR) bulk loading. Slices contain whole pages, so
// packing the next level never needs a page with more than capacity entries.
function pack(entries, capacity, leaves) {
  const pages = Math.ceil(entries.length / capacity);
  const sliceSize = capacity * Math.ceil(pages / Math.ceil(Math.sqrt(pages)));
  const byCenter = axis => (a, b) =>
    (a.bounds[axis] + a.bounds[axis + 2]) - (b.bounds[axis] + b.bounds[axis + 2]);
  entries.sort(byCenter(0));
  const parents = [];
  for (let i = 0; i < entries.length; i += sliceSize) {
    const slice = entries.slice(i, i + sliceSize).sort(byCenter(1));
    for (let j = 0; j < slice.length; j += capacity) {
      const group = slice.slice(j, j + capacity);
      const bounds = group[0].bounds.slice();
      for (let k = 1; k < group.length; k++) union(bounds, group[k].bounds);
      parents.push({bounds, ids: leaves ? group.map(entry => entry.id) : [],
        children: leaves ? [] : group});
    }
  }
  return parents.length === 1 ? parents[0] : pack(parents, capacity, false);
}

export function buildIndex(kind, input, options = {}) {
  const {dimensions: d = 2, capacity = 8, maxDepth = 16} = options;
  const boxes = kind === 'rtree';
  if (!['kdtree', 'quadtree', 'rtree'].includes(kind)) throw new Error('Unknown spatial index');
  if (d !== 2 && !(kind === 'kdtree' && d === 3)) throw new Error('Only k-d trees accept 3D points');
  if (!Number.isInteger(capacity) || capacity < (boxes ? 2 : 1) || capacity > 256) {
    throw new Error(boxes ? 'R-tree capacity must be 2–256' : 'Bucket capacity must be 1–256');
  }
  if (!Number.isInteger(maxDepth) || maxDepth < 0 || maxDepth > 32) {
    throw new Error('Maximum subdivision depth must be 0–32');
  }
  if (!Array.isArray(input) || input.length > (boxes ? 2000 : 5000)) {
    throw new Error('Use at most 5000 points or 2000 rectangles');
  }
  const data = input.map(row => {
    if (boxes) checkBox(row, 2);
    else coordinates(row, d);
    return row.slice();
  });
  let root = null;
  if (data.length) {
    if (boxes) root = pack(data.map((bounds, id) => ({bounds, id})), capacity, true);
    else if (kind === 'quadtree') root = quadTree(data, capacity, maxDepth);
    else root = kdTree(data, d);
  }
  let nodes = 0, depth = 0;
  function measure(node, level) {
    nodes++;
    depth = Math.max(depth, level);
    for (const child of node.children) measure(child, level + 1);
  }
  if (root) measure(root, 1);
  return {kind, dimensions: d, data, root, nodes, depth, capacity, maxDepth};
}
