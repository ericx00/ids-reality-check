import type { Metadata } from 'next'
import { datasetKeys, isReady, pct, results } from '@/lib/results'
import { DATASETS_URL, PAPER_URL, REPO_URL, SHORT_NAMES } from '@/lib/site'


/** "sha256:abcdef…" or "revision abcdef…" shortened to its first 8 hex digits. */
function shortVersion(v: string): string {
  const m = /^(sha256:|revision )([0-9a-f]+)$/.exec(v)
  return m ? `${m[1]}${m[2]!.slice(0, 8)}` : v
}

export const metadata: Metadata = { title: 'How it works' }

export default function Method() {
  const r = isReady(results) && !results.synthetic ? results : null
  return (
    <article className="section prose">
      <h1>How it works</h1>
      <p className="lead">
        One model, trained the way most tutorials do it, then tested a few more honest ways. Everything runs from the
        public repository, so anyone can repeat it.
      </p>

      <h2>The model</h2>
      <p>
        A scikit-learn random forest with 100 trees, the setup behind many &ldquo;99% accurate&rdquo; intrusion detection
        tutorials. Each flow is one NetFlow record: who talked to whom, for how long, how many bytes and packets each way,
        which TCP flags were set, and so on. A flow scored 0.5 or higher counts as an attack.
        {r ? ` Library versions: scikit-learn ${r.versions['scikit-learn']}, pandas ${r.versions.pandas}. Random seed ${r.seed}.` : ''}
      </p>

      <h2>The data</h2>
      <p>
        Two datasets from the University of Queensland&rsquo;s{' '}
        <a href={DATASETS_URL} rel="noopener noreferrer">
          NetFlow v2 collection
        </a>
        . Its authors converted several older captures into the same 43 NetFlow features, which is what makes a fair
        test across networks possible.
      </p>
      {r ? (
        <div className="table-wrap">
          <table>
            <caption>Data used in the latest run</caption>
            <thead>
              <tr>
                <th scope="col">Dataset</th>
                <th scope="col">Network</th>
                <th scope="col" className="num">
                  Flows in file
                </th>
                <th scope="col" className="num">
                  Flows sampled
                </th>
                <th scope="col" className="num">
                  Attacks
                </th>
              </tr>
            </thead>
            <tbody>
              {datasetKeys(r).map((k) => {
                const d = r.datasets[k]!
                return (
                  <tr key={k}>
                    <th scope="row">
                      {d.name}
                      <br />
                      <span className="small muted">
                        <a href={d.sourceUrl} rel="noopener noreferrer">
                          {d.sourceLabel}
                        </a>
                        , file {d.file}, <span className="mono">{shortVersion(d.version)}</span>
                      </span>
                    </th>
                    <td>{d.network}</td>
                    <td className="num">{d.rowsInFile.toLocaleString('en-KE')}</td>
                    <td className="num">{d.rowsSampled.toLocaleString('en-KE')}</td>
                    <td className="num">{pct(d.attackShare)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      <p>
        NF-CSE-CIC-IDS2018-v2 is downloaded from the University of Queensland&rsquo;s own data repository, and NF-ToN-IoT-v2
        from a public Hugging Face mirror pinned to an exact revision. The fingerprint of each file is recorded above. Each
        run samples flows at random from the whole file with a fixed seed.
      </p>

      <p>
        A few rate features divide by a flow&rsquo;s duration, which can be zero, so a value can come out infinite or
        too large to store. Such values are set to 0, or capped at the largest value a model input can hold, before
        training. The in-browser model does the same
        {r && datasetKeys(r).some((k) => (r.datasets[k]?.valuesCleaned ?? 0) > 0)
          ? ` (values changed: ${datasetKeys(r)
              .map((k) => `${r.datasets[k]!.name} ${(r.datasets[k]!.valuesCleaned ?? 0).toLocaleString('en-KE')}`)
              .join(', ')})`
          : ''}
        .
      </p>

      <h2>The tests</h2>
      <ol>
        <li>
          <strong>The tutorial way.</strong> Shuffle all flows, train on 70% and test on the other 30%, using all 43
          features.
        </li>
        <li>
          <strong>Without addresses.</strong> The same, minus source and destination IP addresses and ports. These
          describe the lab&rsquo;s machines rather than the attack, so they let a model recognise the lab.
        </li>
        <li>
          <strong>Without repeats.</strong> Exact repeated flows are removed before the split, so the test set holds no
          copies of training flows.
        </li>
        <li>
          <strong>A new network.</strong> Train on all of one dataset and test on all of the other. This is the closest a
          public dataset gets to deploying the model somewhere new. Gradient boosting is run too, to check whether a
          stronger model fixes it.
        </li>
        <li>
          <strong>No model at all.</strong> Calling every flow an attack, or every flow normal, sets the floor that
          accuracy has to beat.
        </li>
      </ol>

      <h2>What the numbers mean</h2>
      <ul>
        <li>
          <strong>Right overall</strong> (accuracy): share of all flows labelled correctly. It looks good whenever one
          class is common, which is why the no-model rows are there.
        </li>
        <li>
          <strong>Attacks caught</strong> (recall, or detection rate): share of attack flows flagged.
        </li>
        <li>
          <strong>Normal flows flagged</strong> (false positive rate): share of normal flows wrongly flagged. On a busy
          network even 1% means a lot of alerts.
        </li>
      </ul>

      <h2>The model you can try</h2>
      <p>
        The page that scores flows uses a smaller forest (25 trees, at most 160 leaves each) so it loads fast and runs in
        the browser. It learns from each dataset&rsquo;s training split, and the flows it replays come from the held-out
        split. A test in the repository checks that its scores match scikit-learn&rsquo;s exactly.
      </p>
      {r ? (
        <ul>
          {datasetKeys(r).map((k) => {
            const m = r.browserModels[k]!
            return (
              <li key={k}>
                Trained on {SHORT_NAMES[k] ?? k}: caught {pct(m.lab.recall)} of held-out attacks there, and{' '}
                {Object.entries(m.cross)
                  .map(([o, c]) => `${pct(c.recall)} on ${SHORT_NAMES[o] ?? o}`)
                  .join(', ')}
                .
              </li>
            )
          })}
        </ul>
      ) : null}

      <h2>Limits</h2>
      <ul>
        <li>Both datasets are lab captures. A real network would differ from both.</li>
        <li>Runs use a random sample of each file to fit in a free GitHub Actions runner.</li>
        <li>NetFlow v2 has no timestamps, so a test that trains on the past and tests on the future is not possible here.</li>
        <li>
          This repeats a known result. The datasets&rsquo; own authors reported that models trained on one of these
          datasets do poorly on the others. The point of this project is to show it plainly and let anyone check it.
        </li>
      </ul>

      <h2>Run it yourself</h2>
      <pre className="mono small">
        <code>{`pip install -r ml/requirements.txt
cd ml && python fetch.py && python run.py`}</code>
      </pre>
      <p>
        Or start the <a href={`${REPO_URL}/actions/workflows/train.yml`}>training workflow</a> on GitHub. It commits the
        new results, and the site redeploys.
      </p>

      <h2>Sources</h2>
      <ul>
        <li>
          M. Sarhan, S. Layeghy and M. Portmann,{' '}
          <a href={PAPER_URL} rel="noopener noreferrer">
            &ldquo;Towards a Standard Feature Set for Network Intrusion Detection System Datasets&rdquo;
          </a>
          , Mobile Networks and Applications, 2022.
        </li>
        <li>
          I. Sharafaldin, A. H. Lashkari and A. A. Ghorbani, &ldquo;Toward Generating a New Intrusion Detection Dataset
          and Intrusion Traffic Characterization&rdquo;, ICISSP 2018 (CSE-CIC-IDS2018).
        </li>
        <li>N. Moustafa, &ldquo;A new distributed architecture for evaluating AI-based security systems at the edge: Network TON_IoT datasets&rdquo;, Sustainable Cities and Society, 2021.</li>
      </ul>
      <p className="small muted">
        The datasets are offered for research and education with citation. This repository holds only small held-out
        samples, with IP addresses and ports removed.
      </p>
    </article>
  )
}
