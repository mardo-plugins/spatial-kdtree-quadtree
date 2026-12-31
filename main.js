import {editorStudio} from './lib/editor.js';
import {processSpatial, report} from './lib/studio.js';
import {renderSVG} from './lib/svg.js';

export function onLoad(context) {
  return editorStudio(context, {
    name: 'spatial', title: 'Spatial Studio',
    languages: ['spatial', 'kdtree', 'quadtree', 'rtree'], limit: 524288,
    process: processSpatial, exports: {svg: renderSVG, report},
    labels: {svg: 'SVG', report: 'verified results'}
  });
}
