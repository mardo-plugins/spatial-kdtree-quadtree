# Spatial Partition Studio

Explore point clouds and bounding boxes in Markdown. Preview the partitions, inspect the pruning counts and copy verified matches or a self-contained SVG 1.1 diagram. Runs offline in Mardo 1.2.8+ with clipboard access for explicit exports, no document edits and no shortcut bindings.

```sh
mardo plugin install mardo.spatial-kdtree-quadtree
```

For a local checkout, run `mardo plugin install ./spatial-kdtree-quadtree` from the parent directory.

## Find five neighbors

Put the caret inside the fence. Open **View → Command Palette** and choose **Spatial Studio — Preview block**. Use **Copy SVG** or **Copy verified results** to export the diagram or JSON. The closest point to (8, 4) is input ID 7 at (7, 4).

```kdtree
knn 5 8 4
1 2
2 7
2 4
4 3
5 5
6 7
6 1
7 4
8 2
9 6
10 3
11 5
11 1
12 7
13 4
14 2
15 6
```

![Five green neighbors inside a k-d tree with alternating X and Y cuts](screenshots/nearest.png)

## Block guide

Use one query per fence. Write one point or rectangle per line, optionally prefixed by `point` or `box`. IDs start at zero in input order. Comments occupy a line starting with `//`.

| Fence | Records and options |
| --- | --- |
| `spatial` | Defaults to `index kdtree`. Use `index quadtree` or `index rtree` to switch. |
| `kdtree` | `x y` or `x y z`. The first point sets dimension. You can specify `dimensions 2` or `dimensions 3`. |
| `quadtree` | `x y`. Set `capacity 8` (1–256) and `depth 16` (0–32 subdivisions). |
| `rtree` | `xmin ymin xmax ymax`. Set `capacity 8` (2–256 entries per page). |

| Query | Matches |
| --- | --- |
| `knn K x y [z]` | Up to K nearest points. K is a nonnegative integer. Zero returns no matches and skips traversal. |
| `radius R x y [z]` | Points at Euclidean distance ≤ R. Zero includes coincident points. |
| `range xmin ymin xmax ymax` | Points in a closed rectangle. In 3D use `range xmin ymin zmin xmax ymax zmax`. |
| `contains x y` | R-tree rectangles containing the point. |
| `overlap xmin ymin xmax ymax` | R-tree rectangles intersecting the query, including edges and corners. |

```spatial
index kdtree
dimensions 3
point 1 2 0
point 1 2 5
point 4 2 2
radius 3 1 2 1
```

```quadtree
capacity 1
depth 8
0 0
1 1
1 1
2 6
5 3
range 0 0 2 2
```

```rtree
capacity 2
box 0 0 3 2
box 2 1 4 3
box 5 2 8 4
overlap 3 2 5 4
```

## Interpreting a search

The k-d tree cycles through axes and splits at the median. The point-region quadtree uses NW, NE, SW and SE, sending midpoint ties north and east. Coincident points keep separate IDs in one bucket. The R-tree uses Sort-Tile-Recursive bulk packing with enclosing boxes at every level.

Amber shows the query, green the matches. A k-nearest circle reaches the last match. A distance tie can leave additional points on the circle because lower IDs win. For 3D, the diagram projects onto XY and omits Z cuts. All three coordinates participate in the search. JSON includes `d2` and `distance` for ranked queries. Rectangle and range matches use input order.

Depth counts levels, with zero for an empty tree. **Nodes visited** counts nodes entered after bounding tests. **Pruned** is the fraction of all nodes skipped. **Rows tested** counts individual records examined by the index. A separate linear scan verifies every result, including distances and tie order, and is excluded from search telemetry.

Use up to 5,000 points or 2,000 boxes and at most 524,288 UTF-16 units per block. Coordinates and radii accept zero or magnitudes from 1e-100 through 1e9. Radii must be nonnegative.

## Verification

Run `npm test` for the Node suites. On macOS, `node test/verify.mjs` launches the suites and benchmark in Node and Apple JSC from the parent and plugin directories. It compares captured bytes and checks every diagram with `xmllint --noout --nonet`. The 672 seeded cases cover 7,392 oracle comparisons. Each benchmark builds three 5,000-point trees and one 2,000-box tree, verifies 11,000 searches and renders 50 SVGs. No package installation is needed.

[MIT license](LICENSE)
