/** Squarified treemap: lays out weights in a w×h box, largest first, keeping tiles close to square. */
export function squarify(weights: number[], w: number, h: number): { x: number; y: number; w: number; h: number }[] {
  const total = weights.reduce((a, b) => a + b, 0);
  const out: { x: number; y: number; w: number; h: number }[] = new Array(weights.length);
  if (!total || w <= 0 || h <= 0) return weights.map(() => ({ x: 0, y: 0, w: 0, h: 0 }));
  const order = weights.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0]);
  const scale = (w * h) / total;
  let x = 0, y = 0, rw = w, rh = h;
  let row: (readonly [number, number])[] = [];
  const worst = (r: (readonly [number, number])[], side: number) => {
    const s = r.reduce((a, [v]) => a + v * scale, 0);
    const max = Math.max(...r.map(([v]) => v * scale)), min = Math.min(...r.map(([v]) => v * scale));
    return Math.max((side * side * max) / (s * s), (s * s) / (side * side * min));
  };
  const place = (r: (readonly [number, number])[]) => {
    const s = r.reduce((a, [v]) => a + v * scale, 0);
    if (rw >= rh) {
      const cw = s / rh;
      let cy = y;
      for (const [v, i] of r) {
        const ch = (v * scale) / cw;
        out[i] = { x, y: cy, w: cw, h: ch };
        cy += ch;
      }
      x += cw;
      rw -= cw;
    } else {
      const ch = s / rw;
      let cx = x;
      for (const [v, i] of r) {
        const cw = (v * scale) / ch;
        out[i] = { x: cx, y, w: cw, h: ch };
        cx += cw;
      }
      y += ch;
      rh -= ch;
    }
  };
  for (const item of order) {
    if (item[0] <= 0) {
      out[item[1]] = { x, y, w: 0, h: 0 };
      continue;
    }
    const side = Math.min(rw, rh);
    if (!row.length || worst([...row, item], side) <= worst(row, side)) row.push(item);
    else {
      place(row);
      row = [item];
    }
  }
  if (row.length) place(row);
  return out;
}
