"""Scientific invariants and regression checks on the pinned MassBank snapshot."""
import json
from pathlib import Path
import unittest

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.neural_network import MLPClassifier
from threadpoolctl import threadpool_limits

from spectraloop.core import EPS, FEATURES, align, features
from spectraloop.study import (ORDER, decision, encode, evaluate, examples, folds,
                               predict, searches, select)


class StudyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        path = Path(__file__).resolve().parents[1] / "data" / "spectra.json"
        records = json.loads(path.read_text(encoding="utf-8"))
        cls.dev = [r for r in records if r["src"] == "TUE"]
        cls.test = [r for r in records if r["src"] == "AG"]
        cls.tasks = [t for t in searches(cls.test) if t.condition == "clean"]
        with threadpool_limits(1):
            cls.study = select(cls.dev)

    def test_compound_disjoint_folds_and_sources(self):
        def keys(rows):
            return {r["key"][:14] for r in rows}

        self.assertEqual((len(keys(self.dev)), len(keys(self.test))), (31, 20))
        self.assertFalse(keys(self.dev) & keys(self.test))
        held = []
        for train, val in folds(self.dev):
            self.assertFalse(keys(train) & keys(val))
            held.extend(r["id"] for r in val)
        self.assertCountEqual(held, [r["id"] for r in self.dev])
        with self.assertRaises(ValueError):
            select(self.dev + self.test[:1])

    def test_gallery_and_missing_truth(self):
        self.assertEqual(len(self.tasks), 126)
        self.assertEqual(sum(len(t.refs) for t in self.tasks), 1566)
        for t in self.tasks:
            self.assertEqual(t.refs[t.target]["key"], t.query["key"])
            self.assertTrue(all(r["mode"] == t.query["mode"] and r["ce"] != t.query["ce"]
                                for r in t.refs))
        expected = {(r["id"], c) for r in self.dev for c in (10, 20, 40) if c != r["ce"]}
        actual = {(t.query["id"], t.refs[0]["ce"]) for t in searches(self.dev)}
        self.assertEqual(expected - actual, {("TUE00661", 40), ("TUE00662", 40)})

    def test_metadata_does_not_change_scores(self):
        masked = [dict(r, name="?", id=str(i), key=r["key"][::-1], precursor=0)
                  for i, r in enumerate(self.test)]
        other = [t for t in searches(masked) if t.condition == "clean"]
        for a, b in zip(self.tasks, other, strict=True):
            np.testing.assert_array_equal(a.x, b.x)

    def test_scale_invariance_and_one_to_one(self):
        a, b = self.test[0]["peaks"], self.test[1]["peaks"]
        np.testing.assert_allclose(features(a, b), features([(m, 3*v) for m, v in a], b))
        self.assertEqual(align([(10, 1), (10.005, 2)], [(10, 1)]), [(1, 0)])

    def test_no_shared_peaks_suppress_learned_bias(self):
        x = np.array([features([], [(10, 1)]), features([(12, 1)], [(10, 1)])])
        np.testing.assert_array_equal(x, np.zeros((2, len(FEATURES))))
        for model in self.study["models"].values():
            self.assertEqual(decision(predict(model, x)), -1)

    def test_ties_and_margin(self):
        for values in ([.8, .8], [.8, .8 + EPS/2]):
            self.assertEqual(decision(np.array(values)), -1)
        self.assertEqual(decision(np.array([.84, .8]), .05), -1)
        self.assertEqual(decision(np.array([.8, .85]), .05), 1)
        self.assertEqual(decision(np.array([.85, .8]), .05), 0)

    def test_replay_preserves_class_balance(self):
        tasks = list(searches(next(folds(self.dev))[1]))
        _, y, weights, count = examples(tasks, teacher=self.study["models"]["cosine"])
        self.assertGreater(count, 0)
        self.assertAlmostEqual(weights[y].sum(), len(tasks) + 3*count)
        self.assertAlmostEqual(weights[y].sum(), weights[~y].sum())

    def test_export_matches_sklearn(self):
        tasks = [t for t in searches(next(folds(self.dev))[1]) if t.condition == "clean"]
        x, y, w, _ = examples(tasks)
        shared = x[x[:, FEATURES.index("shared_count")] > 0]
        self.assertGreater(len(shared), 1)
        for est in (LogisticRegression(), MLPClassifier(hidden_layer_sizes=(5,), solver="lbfgs",
                                                       alpha=1, max_iter=500, random_state=1)):
            est.fit(x, y, sample_weight=w)
            model = json.loads(json.dumps(encode(est)))
            np.testing.assert_allclose(predict(model, shared), est.predict_proba(shared)[:, 1],
                                       rtol=1e-10, atol=1e-12)

    def test_promotion_rule(self):
        self.assertEqual(self.study["n"], 254)
        self.assertGreater(self.study["replayed"], 0)
        trace = {t["model"]: t for t in self.study["trace"]}
        incumbent = ORDER[0]
        for key in ORDER:
            prev, row = trace[incumbent], trace[key]
            self.assertEqual(row["before"], incumbent)
            clean, drop = row["clean"] - prev["clean"], row["drop"] - prev["drop"]
            self.assertEqual(row["promoted"], clean >= -1 and clean + drop >= 2)
            if row["promoted"]:
                incumbent = key
        self.assertEqual(self.study["winner"], incumbent)

    def test_external_controls_and_paired_accounting(self):
        summary, rows = evaluate(self.tasks, self.study["models"])
        self.assertEqual(summary["mass"], 126)
        metrics = summary["metrics"]
        self.assertEqual(metrics["cosine"]["hits"], 120)
        self.assertEqual(metrics["cosine"]["ci"], [0, 0])
        for key, m in metrics.items():
            self.assertEqual(m["hits"], 120 + m["fixes"] - m["losses"])
            self.assertLessEqual(m["accepted"] - m["wrongAccepted"], m["hits"])
            self.assertEqual(m["openFalse"], sum(r["trials"][key]["falseAccept"] for r in rows))


if __name__ == "__main__":
    unittest.main()
