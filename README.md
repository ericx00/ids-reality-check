# IDS Reality Check

**Live site:** https://ids-reality-check.vercel.app

Network intrusion detection tutorials train a random forest on a public attack dataset and report about 99% accuracy. This project repeats that result, then tests it the way a security team would:

1. **The tutorial way.** Random 70/30 split, all 43 NetFlow features.
2. **Without addresses.** Source and destination IPs and ports removed. They identify the lab's machines, not the attack.
3. **Without repeats.** Exact repeated flows removed before the split, so no test flow has a copy in training.
4. **A new network.** Train on one dataset, test on another the model has never seen, with a random forest and with gradient boosting.
5. **No model.** "Everything is an attack" and "everything is normal", the floor that accuracy has to beat.

The site shows every result side by side, what the model leaned on, and which attack types get through on a new network. A small version of the model runs in your browser: replay held-out flows from either dataset, or score your own NetFlow CSV without uploading it.

## What it found

Trained on about 400,000 real flows from each dataset (December 2026 run):

| Test | CIC-IDS2018 | ToN-IoT |
| --- | --- | --- |
| The tutorial way: accuracy | 99.5% | 99.5% |
| The tutorial way: attacks caught | 96.4% | 99.8% |
| Without repeats: attacks caught | 92.5% | 98.9% |
| Random forest on a new network: attacks caught | 4.5% | 2.0% |
| Gradient boosting on a new network: attacks caught | 12.4% | 32.4% |

The first column under "new network" is a model trained on CIC-IDS2018 and tested on ToN-IoT, and the second is the reverse. The model that scored 99.5% in the lab catches between 2% and 32% of attacks on a network it has not seen. Trained on ToN-IoT and tested on CIC-IDS2018, the random forest's 74.8% accuracy is below the 91.2% you get by calling every flow normal. Exact repeats made up 39% of the CIC-IDS2018 sample and 73% of the ToN-IoT sample.

## How it is built

| Part | What it does |
| --- | --- |
| `ml/fetch.py` | Downloads NF-CSE-CIC-IDS2018-v2 from the University of Queensland's data repository (a headless browser presses its download button) and NF-ToN-IoT-v2 from a Hugging Face mirror pinned to an exact revision, records each file's fingerprint, and samples flows from the whole file with a fixed seed. |
| `ml/run.py` | Runs every experiment, exports a small forest for the browser, and writes `data/results.json`, `public/models/`, `public/samples/` and a parity fixture. |
| `ml/synth.py` | Fake data with the same columns, so CI can run the whole pipeline in a minute. Results from it are marked synthetic, and the test suite refuses to ship them. |
| `lib/forest.ts` | Scores flows with the exported forest. Inputs are rounded to float32 first, as scikit-learn does, and a test checks every score against scikit-learn's to a millionth. |
| `.github/workflows/train.yml` | Runs the pipeline on a free GitHub runner, tests the result, and commits it. The commit redeploys the site on Vercel. |

The datasets share one feature set ([Sarhan, Layeghy and Portmann, 2022](https://doi.org/10.1007/s11036-021-01843-0)), which is what makes a fair cross-network test possible. Running this costs nothing: training uses GitHub Actions, and the site is a Next.js app on Vercel's free tier with no server-side model or database.

## Run it

```bash
pip install -r ml/requirements.txt
cd ml && python fetch.py && python run.py && cd ..
npm ci && npm test && npm run dev
```

Or start **Train and evaluate** from the Actions tab.

## Data and citation

The NetFlow v2 datasets are from the University of Queensland ([dataset page](https://staff.itee.uq.edu.au/marius/NIDS_datasets/)), built from CSE-CIC-IDS2018 (Canadian Institute for Cybersecurity) and ToN-IoT (UNSW Canberra). They are offered for research and education with citation. This repository holds only small held-out samples, with IP addresses and ports removed.

- M. Sarhan, S. Layeghy and M. Portmann, "Towards a Standard Feature Set for Network Intrusion Detection System Datasets", *Mobile Networks and Applications*, 2022.
- I. Sharafaldin, A. H. Lashkari and A. A. Ghorbani, "Toward Generating a New Intrusion Detection Dataset and Intrusion Traffic Characterization", ICISSP 2018.
- N. Moustafa, "A new distributed architecture for evaluating AI-based security systems at the edge: Network TON_IoT datasets", *Sustainable Cities and Society*, 2021.

The cross-dataset drop is a known result; the datasets' own authors reported it. This project shows it plainly and lets anyone repeat it.

## Licence

Code: MIT. Data: see above.
