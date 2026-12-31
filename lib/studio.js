import {buildIndex} from './indexes.js';
import {verifiedSearch} from './query.js';

function readNumber(word) {
  const value = Number(word);
  // A nonzero significand can underflow to ±0 and bypass the magnitude limit.
  if (value === 0 && /^[+-]?[0.]*[1-9]/.test(word)) throw new Error('Number is too small');
  return value;
}

function readQuery(type, args) {
  const numbers = args.map(readNumber);
  if (type === 'range' || type === 'overlap') return {type, bounds: numbers};
  if (type === 'contains') return {type, center: numbers};
  const [value, ...center] = numbers;
  return type === 'knn' ? {type, center, k: value} : {type, center, radius: value};
}

export function parseSpatial(body, lang = 'spatial') {
  let kind = lang === 'spatial' ? null : lang;
  const rows = [], options = {};
  let q, inputType;
  const lines = body.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('//')) continue;
    const words = line.split(/[ \t]+/);
    const key = words[0];
    if (key === 'index' && !kind && words.length === 2) {
      kind = words[1];
    } else if (['dimensions', 'capacity', 'depth'].includes(key) && words.length === 2) {
      const option = key === 'depth' ? 'maxDepth' : key;
      if (Object.hasOwn(options, option)) throw new Error('Repeated option on line ' + (i + 1));
      options[option] = readNumber(words[1]);
    } else if (['knn', 'radius', 'range', 'contains', 'overlap'].includes(key)) {
      if (q) throw new Error('Use one query per fence');
      q = readQuery(key, words.slice(1));
    } else {
      if (key === 'point' || key === 'box') {
        if (inputType && inputType !== key) throw new Error('Keep points and boxes in separate blocks');
        inputType = key;
        words.shift();
      }
      const row = words.map(readNumber);
      if (row.length < 2 || row.length > 4 || !row.every(Number.isFinite)) {
        throw new Error('Invalid row or directive on line ' + (i + 1));
      }
      rows.push(row);
    }
  }
  if (!q) throw new Error('Add a query such as knn 3 0 0 or overlap 0 0 5 5');
  kind ??= 'kdtree';
  if (inputType && (inputType === 'box') !== (kind === 'rtree')) throw new Error('Wrong row type for this index');
  if (kind === 'kdtree' && options.capacity !== undefined) throw new Error('k-d trees store one point per node');
  if (kind !== 'quadtree' && options.maxDepth !== undefined) throw new Error('Only quadtrees support depth');
  if (kind === 'kdtree' && options.dimensions === undefined) {
    options.dimensions = rows[0]?.length ?? q.center?.length ?? q.bounds.length / 2;
  }
  return {kind, rows, options, q};
}

export function processSpatial(body, lang) {
  const {kind, rows, options, q} = parseSpatial(body, lang);
  const index = buildIndex(kind, rows, options);
  return {index, q, ...verifiedSearch(index, q)};
}

export function report({index, q, hits, stats, verified}) {
  return JSON.stringify({
    index: index.kind, dimensions: index.dimensions, query: q,
    verified, stats, matches: hits.map(hit => ({...hit, coordinates: index.data[hit.id]}))
  }, null, 2);
}
