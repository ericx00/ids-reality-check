import Link from 'next/link'

export default function NotFound() {
  return (
    <section className="section">
      <h1>Page not found</h1>
      <p className="lead">That address does not exist on this site.</p>
      <p>
        <Link className="button" href="/">
          See the findings
        </Link>
      </p>
    </section>
  )
}
