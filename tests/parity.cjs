/* Run after python -m spectraloop.run. No browser or npm packages required. */
'use strict';
const assert = require('node:assert/strict');
const Engine = require('../ui/engine.js');
const records = require('../data/spectra.json').filter(row => row.src === 'AG');
const {models, pairs} = require('../build/parity.json');
const queries = require('../build/queries.json');
const expected = new Map(pairs.map(([q, r, x, scores]) => [q + '/' + r, {x, scores}]));
const energies = [10, 20, 40];

assert.equal(records.length, 63);
assert.equal(pairs.length, 1566);
assert.equal(expected.size, pairs.length, 'Repeated query/reference pairs');
assert.ok(Object.keys(models).length > 0, 'No models in parity fixture');
assert.equal(Object.keys(models).length, 7);

let maxError = 0;
function close(actual, target, message) {
  const diff = Math.abs(actual - target);
  assert.ok(diff <= 1e-8, `${message}: got ${actual}, expected ${target}`);
  maxError = Math.max(maxError, diff);
}

for (const q of records) {
  for (const ce of energies) {
    if (q.ce === ce) continue;
    const refs = records.filter(r => r.ce === ce && r.mode === q.mode);
    for (const r of refs) {
      const id = q.id + '/' + r.id;
      const {x, scores} = expected.get(id);
      const result = Engine.features(q.peaks, r.peaks);
      assert.equal(result.x.length, x.length);
      x.forEach((v, k) => close(result.x[k], v, `${id} feature ${k}`));
      for (const [name, model] of Object.entries(models)) {
        close(Engine.score(model, result.x), scores[name], `${id} ${name}`);
      }
    }

    // Rank order within numerical ties is immaterial. Check every position's score.
    for (const [name, model] of Object.entries(models)) {
      const ranked = Engine.rank(q, refs, model);
      const ordered = refs.map(r => expected.get(q.id + '/' + r.id).scores[name]).sort((a, b) => b - a);
      assert.equal(ranked.length, ordered.length);
      ranked.forEach((r, k) => close(r.score, ordered[k], `${q.id} CE${ce} ${name} rank ${k + 1}`));
    }
  }
}

// Match the Python strict hit, margin gate and open-set decision under both conditions.
function pick(ranked, margin = 0) {
  const gap = ranked[0].score - (ranked[1]?.score ?? 0);
  return gap > 1e-9 && gap + 1e-9 >= margin ? ranked[0].id : null;
}

const report = require('../data/run.json');
let decisions = 0;
for (const condition of ['clean', 'drop']) {
  const gated = Object.fromEntries(Object.keys(models).map(m =>
    [m, {accepted: 0, wrongAccepted: 0, openFalse: 0}]));
  const cases = queries[condition];
  assert.equal(cases.length, 126);
  assert.equal(new Set(cases.map(row => row.q + '/' + row.ce)).size, cases.length);
  for (const row of cases) {
    const q = records.find(r => r.id === row.q);
    assert.notEqual(q.ce, row.ce);
    const refs = records.filter(r => r.ce === row.ce && r.mode === q.mode);
    assert.deepEqual(refs.filter(r => r.key === q.key).map(r => r.id), [row.target]);
    const strongest = q.peaks.reduce((a, b) => b[1] > a[1] ? b : a);
    const peaks = condition === 'clean' ? q.peaks : q.peaks.filter(p => p !== strongest);
    for (const [name, model] of Object.entries(models)) {
      const ranked = Engine.rank({peaks}, refs, model);
      const top = pick(ranked);
      const trial = {
        top,
        correct: top === row.target,
        accept: pick(ranked, 0.05) !== null,
        falseAccept: pick(ranked.filter(r => r.id !== row.target), 0.05) !== null,
      };
      assert.deepEqual(trial, row.trials[name], `${condition} ${q.id} CE${row.ce} ${name}`);
      const accepts = list => pick(list, .05) !== null && list[0].score > report.floors[name]+1e-9;
      const tally = gated[name];
      if (accepts(ranked)) {
        tally.accepted++;
        if (!trial.correct) tally.wrongAccepted++;
      }
      if (accepts(ranked.filter(r => r.id !== row.target))) tally.openFalse++;
      decisions++;
    }
  }
  assert.deepEqual(gated, report.audit[condition].withFloor);
}

const q = {peaks: [[50, 1], [50.005, 2]]};
assert.deepEqual(Engine.features(q.peaks, [[50, 1]]).pairs, [[1, 0]]);
for (const model of Object.values(models)) {
  const tied = Engine.rank(q, ['Z', 'A'].map(id => ({id, peaks: [[100, 1]]})), model);
  assert.deepEqual(tied.map(r => [r.id, r.score]), [['A', 0], ['Z', 0]]);
}
console.log(`Parity OK · ${pairs.length} pairs · ${Object.keys(models).length} models · ${decisions} trials · max |Δ| ${maxError.toExponential(2)}`);
