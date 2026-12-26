import { CtaBand, PageHead } from './shared.jsx';

// The industries come from the server (server/industries.js), the same list used at sign-up.
export default function Solutions({ me, goView }) {
  return (
    <>
      <PageHead pill="Solutions" title="Find buyers in your industry">
        Pick your industry when you sign up, and your workspace starts with the right businesses to search for.
      </PageHead>
      <section className="lp-section">
        <div className="lp-feat-grid">
          {(me.industries || []).map((ind) => (
            <div key={ind.id} className="lp-feat-card">
              <h3>{ind.name}</h3>
              <p>Businesses you can search for:</p>
              <ul className="lp-chips">
                {(ind.types || []).map((t) => <li key={t}>{t}</li>)}
              </ul>
            </div>
          ))}
        </div>
        <p className="lp-note">Don't see yours? You can type any business type and any city when you search.</p>
      </section>
      <CtaBand goView={goView} />
    </>
  );
}
