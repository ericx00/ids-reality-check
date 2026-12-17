"""Download and sample the two NetFlow v2 datasets from their Hugging Face mirrors.

Sampling is a fixed-seed Bernoulli draw over the whole file, so the sample is spread over the
entire capture rather than its first rows. The exact file revision is recorded with the sample.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from common import COLUMNS, normalise

DATASETS = {
    "cic2018": {
        "name": "NF-CSE-CIC-IDS2018-v2",
        "network": "a university testbed of 450 Windows and Linux machines on AWS (Canada, 2018)",
        "repo": "Jetlime/NF-CSE-CIC-IDS2018-v2",
    },
    "toniot": {
        "name": "NF-ToN-IoT-v2",
        "network": "an IoT and industrial network testbed (UNSW Canberra, 2019)",
        "repo": "Nora9029/NF-ToN-IoT-v2",
    },
}

CACHE = Path(__file__).resolve().parent / ".cache"


def pick_file(files: list[str]) -> str:
    data = [f for f in files if f.endswith((".csv", ".parquet")) and not f.startswith(".")]
    if not data:
        raise RuntimeError("no CSV or Parquet file in the repository")
    # The held-out split is smaller and already shuffled by the uploader, so it is the cheaper choice.
    test = sorted(f for f in data if "test" in f.lower())
    return test[0] if test else sorted(data)[0]


def sample_csv(path: Path, target: int, rng: np.random.Generator) -> tuple[pd.DataFrame, int]:
    size = path.stat().st_size
    kept: list[pd.DataFrame] = []
    rows = 0
    rate: float | None = None
    for chunk in pd.read_csv(path, usecols=COLUMNS, chunksize=500_000, low_memory=False):
        if rate is None:
            # Estimate the row count from the first chunk's bytes per row.
            approx_rows = size / max(1, len(chunk.to_csv(index=False).encode()) / len(chunk))
            rate = min(1.0, target / max(1.0, approx_rows))
        rows += len(chunk)
        keep = rng.random(len(chunk)) < rate
        kept.append(chunk.loc[keep])
    frame = pd.concat(kept, ignore_index=True)
    return frame, rows


def sample_parquet(path: Path, target: int, rng: np.random.Generator) -> tuple[pd.DataFrame, int]:
    import pyarrow.parquet as pq

    file = pq.ParquetFile(path)
    total = file.metadata.num_rows
    rate = min(1.0, target / max(1, total))
    kept = []
    for batch in file.iter_batches(batch_size=500_000, columns=COLUMNS):
        chunk = batch.to_pandas()
        kept.append(chunk.loc[rng.random(len(chunk)) < rate])
    return pd.concat(kept, ignore_index=True), total


def fetch(key: str, target: int, seed: int) -> dict:
    from huggingface_hub import HfApi, hf_hub_download

    spec = DATASETS[key]
    api = HfApi()
    info = api.dataset_info(spec["repo"])
    revision = info.sha
    files = api.list_repo_files(spec["repo"], repo_type="dataset", revision=revision)
    chosen = pick_file(files)
    print(f"[{key}] {spec['repo']}@{revision[:8]}: downloading {chosen}", flush=True)
    local = Path(hf_hub_download(spec["repo"], chosen, repo_type="dataset", revision=revision))

    rng = np.random.default_rng(seed)
    if chosen.endswith(".parquet"):
        raw, rows = sample_parquet(local, target, rng)
    else:
        raw, rows = sample_csv(local, target, rng)
    frame = normalise(raw)
    CACHE.mkdir(exist_ok=True)
    frame.to_parquet(CACHE / f"{key}.parquet", index=False)
    meta = {
        "key": key,
        "name": spec["name"],
        "network": spec["network"],
        "repo": spec["repo"],
        "revision": revision,
        "file": chosen,
        "rowsInFile": int(rows),
        "rowsSampled": int(len(frame)),
    }
    (CACHE / f"{key}.json").write_text(json.dumps(meta, indent=2))
    print(f"[{key}] kept {len(frame):,} of {rows:,} flows", flush=True)
    return meta


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--rows", type=int, default=int(os.environ.get("SAMPLE_ROWS", "400000")))
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("datasets", nargs="*", default=list(DATASETS))
    args = parser.parse_args()
    for key in args.datasets:
        if key not in DATASETS:
            sys.exit(f"unknown dataset {key}")
        fetch(key, args.rows, args.seed)


if __name__ == "__main__":
    main()
