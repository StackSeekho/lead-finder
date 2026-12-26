import { CtaBand } from './shared.jsx';

const EXPLORE = [
  { href: '#/features', title: 'Features', desc: 'Lead discovery, Auto-Pilot, outreach, pipeline and analytics.' },
  { href: '#/solutions', title: 'Solutions', desc: 'See which buyers you can target in your industry.' },
  { href: '#/integrations', title: 'Integrations', desc: 'Lead sources, WhatsApp, email providers and webhooks.' },
  { href: '#/how-it-works', title: 'How It Works', desc: 'From sign-up to your first replies in four steps.' },
  { href: '#/pricing', title: 'Pricing', desc: 'Plans for individuals, small teams and agencies.' },
];

export default function Home({ goView }) {
  return (
    <>
      <section className="lp-hero">
        <div className="lp-hero-inner">
          <div>
            <span className="lp-eyebrow-dark">Multi-Source Lead Generation &amp; Outreach Platform</span>
            <h1>Discover, Connect and Convert More Business Leads Automatically</h1>
            <p className="lp-hero-sub">
              Find qualified leads from Google Maps, IndiaMART, TradeIndia and LinkedIn, enrich contact details,
              and automate WhatsApp &amp; email outreach – all in one place.
            </p>
            <div className="lp-hero-cta">
              <button type="button" className="lp-btn-white" onClick={() => goView('register')}>Start Free Trial →</button>
              <button type="button" className="lp-btn-ghost" onClick={() => goView('pricing')}>View Pricing</button>
            </div>
            <div className="lp-trust">
              <span>✓ No credit card required</span>
              <span>✓ Setup in 2 minutes</span>
              <span>✓ 7-day free trial</span>
            </div>
          </div>

          <div className="lp-mock-wrap" aria-hidden="true">
            <div className="lp-float-pill">
              <span style={{ width: 28, height: 28, borderRadius: '50%', background: '#dcfce7', color: '#16a34a', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800 }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>
              </span>
              <div>
                <div style={{ fontWeight: 800 }}>Automated Outreach</div>
                <div style={{ fontSize: 10, color: '#64748b' }}>WhatsApp &amp; Email</div>
              </div>
            </div>

            <div className="lp-mock-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <strong style={{ fontSize: 13 }}>Overview Dashboard</strong>
                <span style={{ fontSize: 10, color: '#7c3aed', fontWeight: 700, background: '#f3e8ff', padding: '2px 8px', borderRadius: 999 }}>Live Auto-Pilot</span>
              </div>
              <div className="lp-mock-grid">
                <div className="lp-mock-kpi"><span>Leads Found</span><strong>1,248</strong><em>↑ +32%</em></div>
                <div className="lp-mock-kpi"><span>Contacted</span><strong>986</strong><em>↑ +28%</em></div>
                <div className="lp-mock-kpi"><span>Replied</span><strong>347</strong><em>↑ +41%</em></div>
                <div className="lp-mock-kpi"><span>Won</span><strong>86</strong><em>↑ +37%</em></div>
              </div>
              <div style={{ background: '#faf5ff', border: '1px solid #ede9fe', borderRadius: 10, padding: 10, marginBottom: 10 }}>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Lead &amp; Outreach Trend</div>
                <svg viewBox="0 0 360 72" style={{ width: '100%', height: 68, display: 'block' }}>
                  <defs>
                    <linearGradient id="lpGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#7c3aed" stopOpacity="0.28" />
                      <stop offset="100%" stopColor="#7c3aed" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path d="M 6,58 L 62,48 L 118,52 L 174,34 L 230,30 L 286,18 L 354,10 L 354,70 L 6,70 Z" fill="url(#lpGrad)" />
                  <path d="M 6,58 L 62,48 L 118,52 L 174,34 L 230,30 L 286,18 L 354,10" fill="none" stroke="#7c3aed" strokeWidth="2.5" strokeLinecap="round" />
                  <circle cx="354" cy="10" r="4" fill="#fff" stroke="#7c3aed" strokeWidth="2.5" />
                </svg>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <svg width="74" height="74" viewBox="0 0 74 74">
                  <circle cx="37" cy="37" r="26" fill="none" stroke="#e2e8f0" strokeWidth="10" />
                  <circle cx="37" cy="37" r="26" fill="none" stroke="#7c3aed" strokeWidth="10" strokeDasharray="100 164" transform="rotate(-90 37 37)" />
                  <circle cx="37" cy="37" r="26" fill="none" stroke="#2563eb" strokeWidth="10" strokeDasharray="34 164" strokeDashoffset="-100" transform="rotate(-90 37 37)" />
                  <circle cx="37" cy="37" r="26" fill="none" stroke="#10b981" strokeWidth="10" strokeDasharray="20 164" strokeDashoffset="-134" transform="rotate(-90 37 37)" />
                  <text x="37" y="40" textAnchor="middle" fontSize="11" fontWeight="800" fill="#0f172a">1,248</text>
                </svg>
                <div style={{ flex: 1, display: 'grid', gap: 4, fontSize: 10.5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span><b style={{ color: '#7c3aed' }}>●</b> Google Maps</span><strong>60%</strong></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span><b style={{ color: '#2563eb' }}>●</b> IndiaMART</span><strong>18%</strong></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span><b style={{ color: '#10b981' }}>●</b> TradeIndia</span><strong>10%</strong></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span><b style={{ color: '#f59e0b' }}>●</b> Justdial</span><strong>7%</strong></div>
                </div>
              </div>
            </div>

            <div className="lp-float-list">
              <div className="lp-float-row"><span className="lp-float-check">✓</span> Find Leads</div>
              <div className="lp-float-row"><span className="lp-float-check">✓</span> Enrich Details</div>
              <div className="lp-float-row"><span className="lp-float-check">✓</span> Send Outreach</div>
              <div className="lp-float-row"><span className="lp-float-check">✓</span> Track &amp; Convert</div>
            </div>
          </div>
        </div>
      </section>

      <div className="lp-ind-strip">
        <div className="lp-ind-inner">
          <span style={{ fontSize: 13, fontWeight: 700, color: '#64748b' }}>Trusted by growing businesses in India</span>
          <div className="lp-ind-items">
            <span className="lp-ind-item">🏠 Real Estate</span>
            <span className="lp-ind-item">⚙️ Manufacturing</span>
            <span className="lp-ind-item">💻 IT &amp; SaaS</span>
            <span className="lp-ind-item">🏥 Healthcare</span>
            <span className="lp-ind-item">🎓 Education</span>
            <span className="lp-ind-item">🏦 Finance</span>
          </div>
        </div>
      </div>

      <section className="lp-section">
        <div className="lp-sec-head">
          <span className="lp-sec-pill">Explore</span>
          <h2>Everything you need to find and convert leads</h2>
          <p>A complete lead discovery and outreach platform for Indian businesses.</p>
        </div>
        <div className="lp-explore">
          {EXPLORE.map((x) => (
            <a key={x.href} href={x.href} className="lp-feat-card">
              <h3>{x.title} <span aria-hidden="true">→</span></h3>
              <p>{x.desc}</p>
            </a>
          ))}
        </div>
      </section>

      <CtaBand goView={goView} />
    </>
  );
}
