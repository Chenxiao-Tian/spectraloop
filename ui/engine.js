/* Offline inference. Keep feature order and assignment rules in sync with core.py. */
const Engine = (() => {
  'use strict';

  const TOL = 0.01;
  const sum = xs => xs.reduce((a, b) => a + b, 0);
  const normalize = xs => {
    const total = sum(xs);
    return xs.map(v => v / total);
  };

  function align(a, b) {
    const options = [];
    a.forEach(([m, u], i) => {
      b.forEach(([n, v], j) => {
        const diff = Math.abs(m - n);
        if (diff <= TOL) options.push({product: u * v, diff, i, j});
      });
    });
    options.sort((x, y) => y.product - x.product || x.diff - y.diff || x.i - y.i || x.j - y.j);
    const pairs = [], usedA = new Set(), usedB = new Set();
    for (const {i, j} of options) {
      if (usedA.has(i) || usedB.has(j)) continue;
      pairs.push([i, j]);
      usedA.add(i);
      usedB.add(j);
    }
    return pairs;
  }

  function soften(p) {
    const entropy = -sum(p.map(t => t * Math.log(t)));
    const power = entropy < 3 ? 0.25 + 0.25 * entropy : 1;
    return normalize(p.map(t => t ** power));
  }

  // Only peak arrays reach this function. Identifiers are used for display and tie order.
  function features(a, b) {
    const pairs = align(a, b);
    const n = pairs.length;
    if (!n) return {x: Array(11).fill(0), pairs};
    const p = normalize(a.map(row => row[1]));
    const q = normalize(b.map(row => row[1]));

    function cosine(power) {
      const norm2 = v => sum(v.map(t => t ** (2 * power)));
      const dot = sum(pairs.map(([i, j]) => (p[i] * q[j]) ** power));
      return dot / Math.sqrt(norm2(p) * norm2(q));
    }

    function entropy(u, v) {
      const term = t => t * Math.log2(t);
      return 0.5 * sum(pairs.map(([i, j]) => term(u[i] + v[j]) - term(u[i]) - term(v[j])));
    }

    const coverA = sum(pairs.map(([i]) => p[i]));
    const coverB = sum(pairs.map(([, j]) => q[j]));
    const mass = sum(pairs.map(([i, j]) => Math.exp(-Math.abs(a[i][0] - b[j][0]) / TOL))) / n;
    const maxMz = peaks => Math.max(...peaks.map(row => row[0]));
    const high = 2 * Math.max(...pairs.map(([i]) => a[i][0])) / (maxMz(a) + maxMz(b));
    const x = [
      cosine(1), cosine(0.5), entropy(p, q), entropy(soften(p), soften(q)),
      2 * n / (a.length + b.length), Math.log1p(n),
      Math.min(coverA, coverB), Math.max(coverA, coverB), mass, high, cosine(0.25)
    ];
    return {x, pairs};
  }

  function score(model, x) {
    if (!x[5]) return 0; // No shared peak. Suppress any learned intercept.
    if (model.kind === 'feature') return x[model.index];
    if (model.kind !== 'net') throw new Error('Unknown model type');
    let inputs = x;
    model.layers.forEach(({w, b}, layer) => {
      const output = layer === model.layers.length - 1;
      inputs = b.map((bias, j) => {
        const z = inputs.reduce((acc, value, i) => acc + value * w[i][j], bias);
        return output ? 1 / (1 + Math.exp(-z)) : Math.max(0, z);
      });
    });
    return inputs[0];
  }

  function rank(query, refs, model) {
    return refs.map(ref => {
      const {x, pairs} = features(query.peaks, ref.peaks);
      return {id: ref.id, score: score(model, x), x, pairs};
    }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  }

  return {features, score, rank};
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
