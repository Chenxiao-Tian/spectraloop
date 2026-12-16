"""Rebuild weights, decisions, the audit trail and the offline report."""
from hashlib import sha256
import json
from pathlib import Path

from threadpoolctl import threadpool_limits

from .core import FEATURES, TOL
from .study import CONDITIONS, SEED, evaluate, predict, rejection_audit, searches, select

ROOT = Path(__file__).resolve().parents[1]


def dump(file, obj):
    file.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False)+"\n", encoding="utf-8")


def build(records):
    dev = [r for r in records if r["src"] == "TUE"]
    report = select(dev)
    test = [r for r in records if r["src"] == "AG"]
    if {r["key"][:14] for r in dev} & {r["key"][:14] for r in test}:
        raise ValueError("Source overlap")
    models = report["models"]
    pool = list(searches(test))
    report.update(seed=SEED, features=FEATURES, tolerance=TOL, margin=.05, audit={})
    rows, parity = {}, []
    for cond in CONDITIONS:
        tasks = [t for t in pool if t.condition == cond]
        report["audit"][cond], rows[cond] = evaluate(tasks, models)
        report["audit"][cond]["withFloor"] = rejection_audit(tasks, models, report["floors"])
        if cond == "clean":
            for t in tasks:
                scores = {k: predict(m, t.x) for k, m in models.items()}
                for i, r in enumerate(t.refs):
                    parity.append([t.query["id"], r["id"], t.x[i].tolist(),
                                   {k: float(s[i]) for k, s in scores.items()}])
    return report, rows, dict(models=models, pairs=parity)


def main():
    path = ROOT/"data"/"spectra.json"
    records = json.loads(path.read_text(encoding="utf-8"))
    with threadpool_limits(1):
        report, rows, parity = build(records)
    report["sha256"] = sha256(path.read_bytes()).hexdigest()
    out = ROOT/"build"
    out.mkdir(exist_ok=True)
    dump(out/"parity.json", parity)
    dump(out/"queries.json", rows)
    dump(ROOT/"data"/"run.json", report)
    print("Development CV", report["n"], "per condition · selected", report["winner"])
    for t in report["trace"]:
        print(t["model"], t["clean"], t["drop"], t["promoted"])
    for c in CONDITIONS:
        print("External", c, report["audit"][c]["n"])
        for k, r in report["audit"][c]["metrics"].items():
            print(k, r)
    from .render import render
    render(ROOT, records, report)


if __name__ == "__main__":
    main()
