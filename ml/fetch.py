"""Download and sample the two NetFlow v2 datasets.

NF-CSE-CIC-IDS2018-v2 comes straight from the University of Queensland's data repository, whose
download button is driven by JavaScript, so a headless browser presses it. NF-ToN-IoT-v2 comes from
a Hugging Face mirror pinned to an exact revision. The SHA-256 of every downloaded file is recorded.

Sampling is a fixed-seed Bernoulli draw over the whole file, so the sample is spread over the
entire capture rather than its first rows.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import zipfile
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
        "source": "uq",
        "uuid": "ce5161d0-ef9c-11ed-827d-e762de186848",
    },
    "toniot": {
        "name": "NF-ToN-IoT-v2",
        "network": "an IoT and industrial network testbed (UNSW Canberra, 2019)",
        "source": "hf",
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


def sample_csv(source, size: int, target: int, rng: np.random.Generator) -> tuple[pd.DataFrame, int]:
    """Sample a CSV given as a path or an open binary file, whose uncompressed size is `size` bytes."""
    kept: list[pd.DataFrame] = []
    rows = 0
    rate: float | None = None
    for chunk in pd.read_csv(source, usecols=COLUMNS, chunksize=500_000, low_memory=False):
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


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def download_uq(uuid: str) -> tuple[Path, str]:
    """Press the Download button on a UQ Research Data Manager file page and save the file."""
    from playwright.sync_api import sync_playwright

    page_url = f"https://rdm.uq.edu.au/files/{uuid}"
    CACHE.mkdir(exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(accept_downloads=True)
        page = context.new_page()
        # The page keeps background requests open, so wait for the button rather than a quiet network.
        page.goto(page_url, wait_until="domcontentloaded", timeout=180_000)
        button = page.get_by_role("button", name="Download file")
        try:
            button.wait_for(timeout=180_000)
        except Exception:
            print(f"[uq] page never showed its Download button; title {page.title()!r}", flush=True)
            print(page.inner_text("body")[:1500], flush=True)
            raise
        with page.expect_download(timeout=30 * 60_000) as pending:
            button.click()
        download = pending.value
        name = Path(download.suggested_filename).name or f"{uuid}.zip"
        target = CACHE / f"download-{name}"
        download.save_as(target)
        browser.close()
    return target, page_url


def open_csv(path: Path):
    """Return (opened CSV, uncompressed size, member name) for a CSV or a zip holding one."""
    if zipfile.is_zipfile(path):
        archive = zipfile.ZipFile(path)
        members = [m for m in archive.infolist() if m.filename.lower().endswith(".csv") and not m.filename.startswith("__MACOSX")]
        if not members:
            raise RuntimeError(f"no CSV inside {path.name}")
        # The main flow file is by far the largest member.
        member = max(members, key=lambda m: m.file_size)
        return archive.open(member), member.file_size, member.filename
    return path, path.stat().st_size, path.name


def fetch(key: str, target: int, seed: int) -> dict:
    spec = DATASETS[key]
    rng = np.random.default_rng(seed)
    if spec["source"] == "uq":
        print(f"[{key}] downloading {spec['name']} from the University of Queensland", flush=True)
        local, source_url = download_uq(spec["uuid"])
        source_label = "University of Queensland Research Data Manager"
        version = "sha256:" + sha256(local)
        handle, size, chosen = open_csv(local)
        raw, rows = sample_csv(handle, size, target, rng)
    else:
        from huggingface_hub import HfApi, hf_hub_download

        api = HfApi()
        revision = api.dataset_info(spec["repo"]).sha
        files = api.list_repo_files(spec["repo"], repo_type="dataset", revision=revision)
        chosen = pick_file(files)
        print(f"[{key}] {spec['repo']}@{revision[:8]}: downloading {chosen}", flush=True)
        local = Path(hf_hub_download(spec["repo"], chosen, repo_type="dataset", revision=revision))
        source_url = f"https://huggingface.co/datasets/{spec['repo']}"
        source_label = f"Hugging Face mirror {spec['repo']}"
        version = f"revision {revision}"
        if chosen.endswith(".parquet"):
            raw, rows = sample_parquet(local, target, rng)
        else:
            raw, rows = sample_csv(local, local.stat().st_size, target, rng)

    frame = normalise(raw)
    CACHE.mkdir(exist_ok=True)
    frame.to_parquet(CACHE / f"{key}.parquet", index=False)
    meta = {
        "key": key,
        "name": spec["name"],
        "network": spec["network"],
        "sourceUrl": source_url,
        "sourceLabel": source_label,
        "version": version,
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
