"""Predefined comparisons, training-only feedback and source transfer evaluation."""
from dataclasses import dataclass
from hashlib import sha256

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.neural_network import MLPClassifier

from .core import EPS, FEATURES, features

SEED = 1701
CONDITIONS = ("clean", "drop")
BASE = ("cosine", "sqrt_cosine", "entropy", "weighted_entropy")
ORDER = (*BASE, "linear", "replay", "neural")


@dataclass
class Search:
    query: dict
    refs: list
    target: int
    condition: str
    x: np.ndarray


def searches(records):
    """Hold the gallery fixed for every scorer. No same-CE comparisons."""
    for query in records:
        p = query["peaks"]
        strongest = max(range(len(p)), key=lambda i: p[i][1])
        for ce in sorted({10, 20, 40} - {query["ce"]}):
            refs = [r for r in records if r["mode"] == query["mode"] and r["ce"] == ce
                    and r["src"] == query["src"]]
            target = [i for i, r in enumerate(refs) if r["key"] == query["key"]]
            if not target:
                continue
            if len(target) != 1 or len(refs) < 2:
                raise ValueError("Expected one target and at least one decoy")
            for cond in CONDITIONS:
                peaks = p if cond == "clean" else p[:strongest]+p[strongest+1:]
                yield Search(query, refs, target[0], cond,
                             np.array([features(peaks, r["peaks"]) for r in refs]))


def folds(dev):
    """Keep all spectra of a compound on one side, even in the reference library."""
    keys = sorted({r["key"] for r in dev}, key=lambda k: sha256(k.encode()).hexdigest())
    for i in range(3):
        held = set(keys[i::3])
        yield [r for r in dev if r["key"] not in held], [r for r in dev if r["key"] in held]


def encode(estimator):
    if isinstance(estimator, LogisticRegression):
        layers = [(estimator.coef_.T, estimator.intercept_)]
    else:
        layers = zip(estimator.coefs_, estimator.intercepts_)
    return dict(kind="net", layers=[dict(w=w.tolist(), b=b.tolist()) for w, b in layers])


def predict(model, x):
    if model["kind"] == "feature":
        return x[:, model["index"]]
    output = x
    for i, layer in enumerate(model["layers"]):
        output = output @ layer["w"] + layer["b"]
        if i+1 < len(model["layers"]):
            output = np.maximum(0, output)
    # With no shared peak, a model bias alone is never evidence of a match.
    return np.where(x[:, 5] > 0, 1/(1+np.exp(-output[:, 0])), 0)


def decision(scores, margin=0.0):
    """A tie, no evidence or insufficient separation is a referral (strict miss)."""
    order = np.argsort(-scores, kind="stable")
    best = order[0]
    gap = scores[best] - (scores[order[1]] if len(order) > 1 else 0)
    return int(best) if gap > EPS and gap+EPS >= margin else -1


def examples(tasks, teacher=None):
    """Each query starts balanced. Replay its target and strongest competing error."""
    xs, ys, weights, replayed = [], [], [], 0
    for t in tasks:
        y = np.arange(len(t.refs)) == t.target
        w = np.where(y, 1., 1./(len(y)-1))
        if teacher is not None:
            scores = predict(teacher, t.x)
            rival = np.max(scores[~y])
            if rival > 0 and rival+EPS >= scores[t.target]:
                ties = (~y) & (scores >= rival-EPS)
                w[ties] += 3/ties.sum()
                w[t.target] += 3
                replayed += 1
        xs.append(t.x)
        ys.append(y)
        weights.append(w)
    return np.vstack(xs), np.concatenate(ys), np.concatenate(weights), replayed


def fit(tasks):
    models = {k: dict(kind="feature", index=FEATURES.index(k)) for k in BASE}
    x, y, w, _ = examples([t for t in tasks if t.condition == "clean"])
    models["linear"] = encode(LogisticRegression(C=1, max_iter=500).fit(x, y, sample_weight=w))
    x, y, w, count = examples(tasks, teacher=models["linear"])
    models["replay"] = encode(LogisticRegression(C=1, max_iter=500).fit(x, y, sample_weight=w))
    net = MLPClassifier(hidden_layer_sizes=(12,), solver="lbfgs", alpha=1.0,
                        max_iter=1000, random_state=SEED)
    models["neural"] = encode(net.fit(x, y, sample_weight=w))
    return models, count


def select(dev):
    if {r["src"] for r in dev} != {"TUE"}:
        raise ValueError("Model selection accepts the development source only")
    cv = {k: {c: 0 for c in CONDITIONS} for k in ORDER}
    details = []
    negatives = {k: [] for k in ORDER}
    for train, val in folds(dev):
        models, feedback = fit(list(searches(train)))
        held = list(searches(val))
        for k, m in models.items():
            for t in held:
                scores = predict(m, t.x)
                cv[k][t.condition] += int(decision(scores) == t.target)
                if t.condition == "clean":
                    negatives[k].append(float(np.max(np.delete(scores, t.target))))
        details.append(dict(valKeys=sorted({r["key"] for r in val}), replayed=feedback,
                            queries=len(held)//2))
    incumbent = ORDER[0]
    trace = []
    for k in ORDER:
        diff = {c: cv[k][c]-cv[incumbent][c] for c in CONDITIONS}
        # Guardrail for a demo: net +2 across the two panels and at most one clean hit lost.
        promote = sum(diff.values()) >= 2 and diff["clean"] >= -1
        trace.append(dict(model=k, before=incumbent, promoted=promote, delta=diff, **cv[k]))
        if promote:
            incumbent = k
    # Exploratory rejection policy: beat the 95th percentile of held-out decoy maxima.
    floors = {k: float(np.quantile(v, .95, method="higher")) for k, v in negatives.items()}
    models, feedback = fit(list(searches(dev)))
    return dict(winner=incumbent, floors=floors, trace=trace, folds=details, replayed=feedback,
                n=sum(d["queries"] for d in details), models=models)


def interval(keys, delta):
    """Paired cluster bootstrap by query compound, conditional on this fixed gallery."""
    groups = sorted(set(keys))
    totals = np.array([[sum(v for k, v in zip(keys, delta) if k == g), keys.count(g)]
                       for g in groups])
    rng = np.random.default_rng(SEED)
    draws = totals[rng.integers(len(groups), size=(10000, len(groups)))].sum(axis=1)
    return np.round(100*np.quantile(draws[:, 0]/draws[:, 1], [.025, .975]), 3).tolist()


def rejection_audit(tasks, models, floors, margin=0.05):
    """Exploratory OOF floors. Evaluate after freezing them on the development set."""
    results = {}
    for k, model in models.items():
        accepted = wrong = open_false = 0
        for t in tasks:
            s = predict(model, t.x)
            missing = np.delete(s, t.target)
            if decision(s, margin) != -1 and max(s) > floors[k]+EPS:
                accepted += 1
                wrong += int(decision(s) != t.target)
            open_false += int(decision(missing, margin) != -1 and max(missing) > floors[k]+EPS)
        results[k] = dict(accepted=accepted, wrongAccepted=wrong, openFalse=open_false)
    return results


def evaluate(tasks, models, margin=0.05):
    scores = {k: [predict(m, t.x) for t in tasks] for k, m in models.items()}
    results, rows = {}, []
    for i, t in enumerate(tasks):
        refs = t.refs
        q = t.query
        controls = [j for j, r in enumerate(refs) if abs(q["precursor"]-r["precursor"]) <= .01]
        item = dict(q=q["id"], ce=refs[0]["ce"], target=refs[t.target]["id"],
                    mass=len(controls) == 1 and controls[0] == t.target, trials={})
        for k, ss in scores.items():
            s = ss[i]
            pred = decision(s)
            choice = decision(s, margin)
            item["trials"][k] = dict(top=refs[pred]["id"] if pred != -1 else None,
                                      correct=pred == t.target, accept=choice != -1,
                                      falseAccept=decision(np.delete(s, t.target), margin) != -1)
        rows.append(item)
    keys = [t.query["key"] for t in tasks]
    for k in models:
        trials = [r["trials"][k] for r in rows]
        changes = [int(t["correct"])-int(r["trials"]["cosine"]["correct"])
                   for t, r in zip(trials, rows)]
        results[k] = dict(hits=sum(t["correct"] for t in trials),
                          accepted=sum(t["accept"] for t in trials),
                          wrongAccepted=sum(t["accept"] and not t["correct"] for t in trials),
                          openFalse=sum(t["falseAccept"] for t in trials),
                          fixes=changes.count(1), losses=changes.count(-1), ci=interval(keys, changes))
    return dict(n=len(tasks), mass=sum(r["mass"] for r in rows), metrics=results), rows
