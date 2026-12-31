import {union} from './geometry.js';

const ENTITIES = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;', '\n': '&#10;', '\r': '&#13;'};
function xmlText(value) {
  // Unicode mode keeps valid surrogate pairs together. XML 1.0 forbids lone halves.
  return String(value).replace(/[&<>"'\u0000-\u0008\u000a-\u001f\ud800-\udfff\ufffe\uffff]/gu,
    c => ENTITIES[c] ?? '\ufffd');
}

const INK = '#172e43', GREEN = '#048253', GOLD = '#c3650b';
const BLUE = '#3564c8', MAGENTA = '#aa4592';
const NAMES = {kdtree: 'k-d tree', quadtree: 'PR quadtree', rtree: 'STR R-tree'};
const QUERY = {knn: 'nearest neighbors', radius: 'radius', range: 'range',
  contains: 'point in box', overlap: 'overlap'};

function n(value) {
  return Math.round(value * 100) / 100;
}

function label(x, y, text, size = 14, fill = INK, weight = 500) {
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${weight}">${xmlText(text)}</text>`;
}

function xy(box) {
  const d = box.length / 2;
  return [box[0], box[1], box[d], box[d + 1]];
}

// One isotropic map for points, boundaries and query radii. Center on the
// union of data and query so out-of-domain searches stay visible.
function viewport({index, q, hits}) {
  const radius = q.radius ?? (q.type === 'knn' && hits.length ? hits[hits.length - 1].distance : 0);
  // Subtract the query origin before adding radii or averaging endpoints.
  // Large absolute coordinates can otherwise swallow a narrow extent.
  const [ox, oy] = q.center ?? q.bounds;
  function relative(bounds) {
    const [a,b,c,d] = xy(bounds);
    return [a - ox, b - oy, c - ox, d - oy];
  }
  const box = q.bounds ? relative(q.bounds) : [-radius, -radius, radius, radius];
  if (index.root) union(box, relative(index.root.bounds));
  const [x0, y0, x1, y1] = box;
  const size = Math.max((x1 - x0) / 820, (y1 - y0) / 368) || 1;
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  return {
    x: v => n(480 + (v - ox - mx) / size), y: v => n(300 - (v - oy - my) / size),
    radius: n(radius / size)
  };
}

function rectangle(box, map, style) {
  const x1 = map.x(box[0]), y1 = map.y(box[3]);
  const w = n(map.x(box[2]) - x1), h = n(map.y(box[1]) - y1);
  const x = n(x1 - Math.max(0, 0.7 - w) / 2), y = n(y1 - Math.max(0, 0.7 - h) / 2);
  return `<rect x="${x}" y="${y}" width="${Math.max(w, 0.7)}" height="${Math.max(h, 0.7)}" ${style}/>`;
}

function partitions(index, map, layers) {
  if (!index.root) return;
  const {x, y} = map;
  const vertical = [], horizontal = [];
  function draw(node, region, level) {
    const [left, bottom, right, top] = region;
    if (index.kind === 'kdtree') {
      // Keep k-d partition edges in screen space to avoid a lossy round trip.
      const point = index.data[node.ids[0]];
      const cut = node.axis === 0 ? x(point[0]) : y(point[1]);
      if (node.axis === 0) vertical.push(`M${cut} ${top}V${bottom}`);
      if (node.axis === 1) horizontal.push(`M${left} ${cut}H${right}`);
      for (let i = 0; i < node.children.length; i++) {
        const side = region.slice();
        // A Z split leaves both projected extents intact.
        if (node.axis < 2) side[node.axis + (i ? 0 : 2)] = cut;
        draw(node.children[i], side, level + 1);
      }
    } else {
      if (index.kind === 'quadtree') {
        if (!level) layers.push(rectangle(node.bounds, map, 'stroke="#455577" fill="none"'));
        if (node.mid) {
          vertical.push(`M${x(node.mid[0])} ${y(top)}V${y(bottom)}`);
          horizontal.push(`M${x(left)} ${y(node.mid[1])}H${x(right)}`);
        }
      } else {
        const color = level % 2 ? MAGENTA : BLUE;
        const width = Math.max(0.8, 2.6 - level * 0.45);
        layers.push(rectangle(node.bounds, map,
          `fill="${color}" fill-opacity="0.035" stroke="${color}" stroke-opacity="0.65" stroke-width="${n(width)}"`));
      }
      for (const child of node.children) draw(child, child.bounds, level + 1);
    }
  }
  draw(index.root, index.kind === 'kdtree' ? [52,502,908,98] : index.root.bounds, 0);
  function cuts(paths, color) {
    if (paths.length) layers.push(`<path d="${paths.join('')}" fill="none" stroke="${color}" stroke-opacity="0.58"/>`);
  }
  cuts(vertical, BLUE);
  cuts(horizontal, MAGENTA);
}

function records({index, hits}, map, layers) {
  const marked = new Set(hits.map(hit => hit.id));
  const r = index.data.length > 500 ? 2 : index.data.length > 100 ? 3.2 : 4.8;
  const front = [];
  for (let id = 0; id < index.data.length; id++) {
    const row = index.data[id], match = marked.has(id);
    const color = match ? GREEN : INK, target = match ? front : layers;
    if (index.kind === 'rtree') {
      const style = match ? `stroke="${GREEN}" stroke-width="2" fill="${GREEN}" fill-opacity="0.13"` :
        `stroke="${INK}" stroke-opacity="0.4" fill="none"`;
      target.push(rectangle(row, map, style));
      if (!match) continue;
    }
    const px = row.length === 4 ? n((map.x(row[0]) + map.x(row[2])) / 2) : map.x(row[0]);
    const py = row.length === 4 ? n((map.y(row[1]) + map.y(row[3])) / 2) : map.y(row[1]);
    target.push(`<circle cx="${px}" cy="${py}" r="${match ? r + 1.5 : r}" fill="${color}" stroke="#fff" stroke-width="0.9"/>`);
  }
  layers.push(front.join(''));
}

function query(q, map, layers) {
  const style = `stroke="${GOLD}" stroke-width="2" stroke-dasharray="7 4" fill="#ffb53c" fill-opacity="0.12"`;
  if (q.bounds) {
    layers.push(rectangle(xy(q.bounds), map, style));
  } else {
    const x = map.x(q.center[0]), y = map.y(q.center[1]);
    if (map.radius) layers.push(`<circle cx="${x}" cy="${y}" r="${map.radius}" ${style}/>`);
    layers.push(`<path d="M${n(x - 12)} ${y}h24M${x} ${n(y - 12)}v24" stroke="${GOLD}" stroke-width="2"/>`);
  }
}

export function renderSVG(result) {
  const {index, q, hits, stats, verified} = result;
  const map = viewport(result);
  const head = NAMES[index.kind] + '   /   ' + (q.type === 'knn' ? q.k + ' ' : '') + QUERY[q.type];
  const axes = index.kind === 'rtree' ? ['Even level', 'Odd level'] : ['X split', 'Y split'];
  const layers = [
    '<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="960" height="650" viewBox="0 0 960 650">',
    `<title>${xmlText(head)} · ${hits.length} matches</title>`,
    '<g font-family="Helvetica, Arial, sans-serif"><rect width="960" height="650" rx="16" fill="#f5f8fb"/>',
    label(36, 46, head, 25, INK, 700),
    label(36, 72, index.dimensions === 3 ? '3D search  ·  XY projection, Z cuts omitted' :
      '2D search  ·  Cartesian coordinates', 14, '#516479'),
    label(555, 66, axes[0], 14, BLUE, 700), label(660, 66, axes[1], 14, MAGENTA, 700),
    label(765, 66, 'Query', 14, GOLD, 700), label(846, 66, 'Match', 14, GREEN, 700),
    '<rect x="36" y="86" width="888" height="428" rx="8" fill="#fff" stroke="#d6dfe8"/>'
  ];
  partitions(index, map, layers);
  query(q, map, layers);
  records(result, map, layers);
  const fields = [
    ['MATCHES', hits.length + ' / ' + stats.total], ['LEVELS', stats.depth],
    ['NODES VISITED', stats.visited + ' / ' + stats.nodes], ['PRUNED', stats.prunedPercent.toFixed(1) + '%'],
    ['ROWS TESTED', stats.tested]
  ];
  fields.forEach(([caption, value], i) => {
    const x = 44 + i * 180;
    layers.push(label(x, 544, caption, 12, '#516479', 700), label(x, 573, value, 22, INK, 600));
  });
  const ids = hits.slice(0, 8).map(hit => hit.id).join(', ') + (hits.length > 8 ? ' …' : '');
  layers.push('<path d="M36 591H924" stroke="#c7d3de"/>',
    label(44, 621, ids ? 'Input IDs   ' + ids : 'No matches', 15),
    label(696, 621, verified ? 'Verified by full scan' : 'Index results', 16, verified ? GREEN : INK, 700),
    '</g></svg>');
  return layers.join('');
}
