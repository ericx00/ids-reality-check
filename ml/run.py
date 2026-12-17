"""Run every experiment and write the results, browser models, replay samples and parity fixtures.

Reads the samples that fetch.py (or synth.py, for local testing) left in ml/.cache/.
"""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
import sklearn
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.metrics import confusion_matrix, roc_auc_score
from sklearn.model_selection import train_test_split

from common import ATTACK, BEHAVIOUR, FEATURE_SETS, LABEL

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
CACHE = HERE / ".cache"
SEED = 7


def model(kind: str):
    if kind == "rf":
        # The reel's recipe: a random forest with default-ish settings.
        return RandomForestClassifier(n_estimators=100, n_jobs=-1, random_state=SEED, min_samples_leaf=1)
    if kind == "hgb":
        return HistGradientBoostingClassifier(random_state=SEED, max_iter=300)
    raise ValueError(kind)


def metrics(y_true: np.ndarray, proba: np.ndarray, attacks: pd.Series | None = None) -> dict:
    pred = (proba >= 0.5).astype(int)
    tn, fp, fn, tp = confusion_matrix(y_true, pred, labels=[0, 1]).ravel()
    total = tn + fp + fn + tp
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    out = {
        "accuracy": (tp + tn) / total if total else 0.0,
        "precision": precision,
        "recall": recall,
        "f1": 2 * precision * recall / (precision + recall) if precision + recall else 0.0,
        "falsePositiveRate": fp / (fp + tn) if fp + tn else 0.0,
        "rocAuc": float(roc_auc_score(y_true, proba)) if len(set(y_true)) == 2 else None,
        "confusion": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
    }
    if attacks is not None:
        per = {}
        frame = pd.DataFrame({"attack": attacks.to_numpy(), "y": y_true, "pred": pred})
        for name, group in frame[frame.y == 1].groupby("attack"):
            per[str(name)] = {"flows": int(len(group)), "caught": float(group.pred.mean())}
        out["perAttack"] = dict(sorted(per.items(), key=lambda kv: -kv[1]["flows"]))
    return {k: (round(v, 6) if isinstance(v, float) else v) for k, v in out.items()}


def fit_predict(kind: str, train: pd.DataFrame, test: pd.DataFrame, features: list[str]):
    clf = model(kind)
    clf.fit(train[features].to_numpy(np.float32), train[LABEL].to_numpy())
    return clf, clf.predict_proba(test[features].to_numpy(np.float32))[:, 1]


# Some NetFlow v2 rate features divide by a zero duration, so a few rows hold infinity. The browser
# (lib/forest.ts, lib/csv.ts) reads any value that is not a finite number as 0 and caps the rest
# at the float32 range; this does the same, so both sides see identical inputs.
F32_MAX = float(np.finfo(np.float32).max)


def finite(frame: pd.DataFrame, features: list[str]) -> tuple[pd.DataFrame, int]:
    values = frame[features].apply(pd.to_numeric, errors="coerce").to_numpy(np.float64, copy=True)
    bad = ~np.isfinite(values)
    values[bad] = 0.0
    too_big = np.abs(values) > F32_MAX
    np.clip(values, -F32_MAX, F32_MAX, out=values)
    out = frame.copy()
    out[features] = values
    return out, int(bad.sum() + too_big.sum())


def dedupe(frame: pd.DataFrame) -> pd.DataFrame:
    """Drop repeated flows: identical behaviour and label. Repeats let a model pass by memory."""
    return frame.drop_duplicates(subset=BEHAVIOUR + [LABEL]).reset_index(drop=True)


def split(frame: pd.DataFrame):
    return train_test_split(frame, test_size=0.3, random_state=SEED, stratify=frame[LABEL])


def export_forest(clf: RandomForestClassifier, features: list[str]) -> dict:
    """A compact, dependency-free form of the forest for the browser.

    Each tree is four parallel arrays: feature index (-1 for a leaf), threshold (or, for a leaf,
    the attack probability), left child and right child. sklearn compares float32 inputs against
    float64 thresholds with <=, and the browser does the same.
    """
    trees = []
    for est in clf.estimators_:
        t = est.tree_
        value = t.value[:, 0, :]
        share = value[:, 1] / value.sum(axis=1)
        leaf = t.children_left == -1
        trees.append({
            "f": [int(x) if not lf else -1 for x, lf in zip(t.feature, leaf)],
            "t": [round(float(s), 6) if lf else float(th) for th, s, lf in zip(t.threshold, share, leaf)],
            "l": [int(x) for x in t.children_left],
            "r": [int(x) for x in t.children_right],
        })
    return {"features": features, "trees": trees}


def browser_forest() -> RandomForestClassifier:
    # Small enough to load in a browser in well under a second.
    return RandomForestClassifier(
        n_estimators=25, max_depth=12, max_leaf_nodes=160, min_samples_leaf=5,
        n_jobs=-1, random_state=SEED,
    )


def replay_sample(frame: pd.DataFrame, n: int) -> pd.DataFrame:
    """Benign flows plus a few of every attack type, in a shuffled order."""
    rng = np.random.default_rng(SEED)
    attacks = frame[frame[LABEL] == 1]
    benign = frame[frame[LABEL] == 0]
    kinds = attacks[ATTACK].unique()
    per_kind = max(1, (n // 2) // max(1, len(kinds)))
    parts = [benign.sample(min(len(benign), n // 2), random_state=SEED)]
    for kind in kinds:
        group = attacks[attacks[ATTACK] == kind]
        parts.append(group.sample(min(len(group), per_kind), random_state=SEED))
    out = pd.concat(parts)
    return out.iloc[rng.permutation(len(out))].reset_index(drop=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=str(ROOT))
    parser.add_argument("--replay", type=int, default=400)
    args = parser.parse_args()
    out = Path(args.out)

    keys = sorted(p.stem for p in CACHE.glob("*.parquet"))
    if len(keys) < 2:
        raise SystemExit("need two datasets in ml/.cache; run fetch.py first")
    numeric = sorted({f for fs in FEATURE_SETS.values() for f in fs} | set(BEHAVIOUR))
    data, replaced = {}, {}
    for k in keys:
        data[k], replaced[k] = finite(pd.read_parquet(CACHE / f"{k}.parquet"), numeric)
    meta = {k: json.loads((CACHE / f"{k}.json").read_text()) for k in keys}
    clean = {k: dedupe(v) for k, v in data.items()}

    datasets = {}
    for k in keys:
        frame = data[k]
        datasets[k] = {
            **meta[k],
            "attackShare": round(float(frame[LABEL].mean()), 6),
            "valuesCleaned": replaced[k],
            "duplicateShare": round(1 - len(clean[k]) / len(frame), 6),
            "flowsAfterDedupe": int(len(clean[k])),
            "attackTypes": {str(a): int(c) for a, c in frame.loc[frame[LABEL] == 1, ATTACK].value_counts().items()},
        }

    experiments = []
    importances = {}

    def record(**kw):
        experiments.append(kw)
        m = kw["metrics"]
        print(f"{kw['id']:<40} acc {m['accuracy']:.4f}  recall {m['recall']:.4f}  fpr {m['falsePositiveRate']:.4f}", flush=True)

    for k in keys:
        # 1. The reel's method: random split, every feature, duplicates left in.
        train, test = split(data[k])
        clf, proba = fit_predict("rf", train, test, FEATURE_SETS["all"])
        record(id=f"lab-all-{k}", group="lab", train=k, test=k, features="all", dedupe=False, model="rf",
               metrics=metrics(test[LABEL].to_numpy(), proba))
        ranked = sorted(zip(FEATURE_SETS["all"], clf.feature_importances_), key=lambda x: -x[1])[:10]
        importances[k] = [{"feature": f, "importance": round(float(v), 6)} for f, v in ranked]

        # 2. Same, without who-talked-to-whom.
        clf, proba = fit_predict("rf", train, test, BEHAVIOUR)
        record(id=f"lab-behaviour-{k}", group="lab", train=k, test=k, features="behaviour", dedupe=False, model="rf",
               metrics=metrics(test[LABEL].to_numpy(), proba))

        # 3. Same, with repeated flows removed before splitting.
        train, test = split(clean[k])
        clf, proba = fit_predict("rf", train, test, BEHAVIOUR)
        record(id=f"lab-clean-{k}", group="lab", train=k, test=k, features="behaviour", dedupe=True, model="rf",
               metrics=metrics(test[LABEL].to_numpy(), proba, test[ATTACK]))

        # Baseline: say "attack" for every flow in that test set.
        y = test[LABEL].to_numpy()
        record(id=f"baseline-attack-{k}", group="baseline", train=None, test=k, features=None, dedupe=True, model="always-attack",
               metrics=metrics(y, np.ones(len(y))))
        record(id=f"baseline-benign-{k}", group="baseline", train=None, test=k, features=None, dedupe=True, model="always-benign",
               metrics=metrics(y, np.zeros(len(y))))

    # 4. A new network: train on one dataset, test on the other.
    for a in keys:
        for b in keys:
            if a == b:
                continue
            for kind in ("rf", "hgb"):
                _, proba = fit_predict(kind, clean[a], clean[b], BEHAVIOUR)
                record(id=f"cross-{kind}-{a}-to-{b}", group="cross", train=a, test=b, features="behaviour", dedupe=True,
                       model=kind, metrics=metrics(clean[b][LABEL].to_numpy(), proba, clean[b][ATTACK]))
            _, proba = fit_predict("rf", clean[a], clean[b], FEATURE_SETS["all"])
            record(id=f"cross-all-{a}-to-{b}", group="cross", train=a, test=b, features="all", dedupe=True, model="rf",
                   metrics=metrics(clean[b][LABEL].to_numpy(), proba))

    # 5. The small models the website runs, plus the flows it replays.
    (out / "public" / "models").mkdir(parents=True, exist_ok=True)
    (out / "public" / "samples").mkdir(parents=True, exist_ok=True)
    browser = {}
    # Each browser model learns from its dataset's training split only. The replayed flows come
    # from the held-out split, so the site never scores a flow the model has already seen.
    held = {k: split(clean[k]) for k in keys}
    replays = {k: replay_sample(held[k][1], args.replay) for k in keys}
    parity = {"features": BEHAVIOUR, "cases": []}
    for a in keys:
        train, test = held[a]
        small = browser_forest().fit(train[BEHAVIOUR].to_numpy(np.float32), train[LABEL].to_numpy())
        lab = metrics(test[LABEL].to_numpy(), small.predict_proba(test[BEHAVIOUR].to_numpy(np.float32))[:, 1])
        exported = export_forest(small, BEHAVIOUR)
        exported.update({"trainedOn": a, "datasetName": meta[a]["name"]})
        (out / "public" / "models" / f"{a}.json").write_text(json.dumps(exported, separators=(",", ":")))
        cross = {}
        for b in keys:
            if b != a:
                cross[b] = metrics(clean[b][LABEL].to_numpy(), small.predict_proba(clean[b][BEHAVIOUR].to_numpy(np.float32))[:, 1])
        browser[a] = {
            "file": f"/models/{a}.json",
            "trees": len(small.estimators_),
            "nodes": int(sum(e.tree_.node_count for e in small.estimators_)),
            "lab": lab,
            "cross": cross,
        }
        for b in keys:
            rows = replays[b][BEHAVIOUR].to_numpy(np.float64)
            parity["cases"].append({
                "model": a,
                "sample": b,
                "proba": [round(float(p), 9) for p in small.predict_proba(rows.astype(np.float32))[:, 1]],
            })

    for k, frame in replays.items():
        sample = {
            "dataset": k,
            "datasetName": meta[k]["name"],
            "features": BEHAVIOUR,
            "rows": frame[BEHAVIOUR].to_numpy(np.float64).tolist(),
            "label": frame[LABEL].astype(int).tolist(),
            "attack": frame[ATTACK].astype(str).tolist(),
        }
        (out / "public" / "samples" / f"{k}.json").write_text(json.dumps(sample, separators=(",", ":")))

    (out / "tests" / "fixtures").mkdir(parents=True, exist_ok=True)
    (out / "tests" / "fixtures" / "parity.json").write_text(json.dumps(parity, separators=(",", ":")))

    results = {
        "status": "ready",
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "synthetic": any(m.get("synthetic") for m in meta.values()),
        "versions": {"scikit-learn": sklearn.__version__, "pandas": pd.__version__},
        "seed": SEED,
        "datasets": datasets,
        "experiments": experiments,
        "importances": importances,
        "browserModels": browser,
    }
    (out / "data").mkdir(exist_ok=True)
    (out / "data" / "results.json").write_text(json.dumps(results, indent=2) + "\n")
    print("wrote data/results.json", flush=True)


if __name__ == "__main__":
    main()
