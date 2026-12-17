"""Make two small fake datasets with the NetFlow v2 columns, for testing the pipeline offline.

Results from these are marked synthetic and the test suite refuses to ship them.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

from common import FEATURES, normalise

CACHE = Path(__file__).resolve().parent / ".cache"


def make(key: str, n: int, shift: float, seed: int, attacks: list[str]) -> None:
    rng = np.random.default_rng(seed)
    label = (rng.random(n) < 0.4).astype(int)
    frame = pd.DataFrame({f: rng.gamma(2.0, 50.0, n).round() for f in FEATURES})
    frame["IPV4_SRC_ADDR"] = [f"10.{shift:.0f}.{rng.integers(0, 255)}.{rng.integers(1, 255)}" for _ in range(n)]
    frame["IPV4_DST_ADDR"] = [f"192.168.{int(l)}.{rng.integers(1, 255)}" for l in label]
    frame["L4_DST_PORT"] = np.where(label == 1, 80, rng.integers(1, 65535, n))
    frame["IN_BYTES"] = frame["IN_BYTES"] + label * (300 + shift * 400)
    frame["MIN_TTL"] = 64 if shift == 0 else 128
    frame.loc[: n // 10, "IN_PKTS"] = 3  # some exact repeats
    frame["Label"] = label
    frame["Attack"] = np.where(label == 1, rng.choice(attacks, n), "Benign")
    frame.loc[: n // 10, list(FEATURES)] = frame.loc[0, list(FEATURES)].to_numpy()
    out = normalise(frame)
    CACHE.mkdir(exist_ok=True)
    out.to_parquet(CACHE / f"{key}.parquet", index=False)
    (CACHE / f"{key}.json").write_text(json.dumps({
        "key": key, "name": f"synthetic-{key}", "network": "synthetic",
        "sourceUrl": "https://example.invalid/", "sourceLabel": "synthetic", "version": "none", "file": "none", "rowsInFile": n, "rowsSampled": n, "synthetic": True,
    }))


if __name__ == "__main__":
    make("cic2018", 30_000, 0.0, 1, ["DDoS", "Bot", "Brute Force"])
    make("toniot", 30_000, 3.0, 2, ["scanning", "xss", "ddos"])
    print("synthetic data written to ml/.cache")
