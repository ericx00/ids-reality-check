import { REPO_URL } from '@/lib/site'

export function Pending() {
  return (
    <div className="paused" role="status">
      <h3>The first training run has not finished yet</h3>
      <p>
        The models are trained in GitHub Actions from the public datasets, and the results are committed back to the
        repository. Once a run finishes, this page fills in by itself.
      </p>
      <p>
        <a href={`${REPO_URL}/actions`} rel="noopener noreferrer">
          See the training runs
        </a>
      </p>
    </div>
  )
}
