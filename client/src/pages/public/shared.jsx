// Content and small blocks shared by the public (logged-out) pages.
export const FEATURES = [
  {
    title: 'Multi-Source Lead Discovery',
    desc: 'Find business leads from Google Maps, IndiaMART, TradeIndia, Justdial and LinkedIn.',
    bg: '#f3e8ff',
    color: '#7c3aed',
    icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" /></svg>,
  },
  {
    title: 'Auto-Pilot Lead Generation',
    desc: 'Automate lead discovery, data enrichment and lead saving on a schedule.',
    bg: '#ede9fe',
    color: '#6d28d9',
    icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>,
  },
  {
    title: 'WhatsApp & Email Outreach',
    desc: 'Send personalized messages, follow-ups and nurture leads automatically.',
    bg: '#dcfce7',
    color: '#16a34a',
    icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>,
  },
  {
    title: 'Sales Pipeline & Follow-ups',
    desc: 'Manage leads in a visual pipeline and never miss a follow-up.',
    bg: '#f3e8ff',
    color: '#7c3aed',
    icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="5" height="18" rx="1" /><rect x="10" y="3" width="5" height="12" rx="1" /><rect x="17" y="3" width="4" height="8" rx="1" /></svg>,
  },
  {
    title: 'Analytics & Reports',
    desc: 'Track performance, reply rates and conversions to grow faster.',
    bg: '#dbeafe',
    color: '#2563eb',
    icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="20" x2="18" y2="10" /><line x1="12" y1="20" x2="12" y2="4" /><line x1="6" y1="20" x2="6" y2="14" /></svg>,
  },
  {
    title: 'Team & Workspace',
    desc: 'Work with your team, set roles and permissions, and manage access with ease.',
    bg: '#ede9fe',
    color: '#6d28d9',
    icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>,
  },
];

export const STEPS = [
  { n: 1, title: 'Set Your Target', desc: 'Choose industry, city and lead sources.', icon: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /></svg> },
  { n: 2, title: 'Discover Leads', desc: 'Automatically find and enrich qualified leads.', icon: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" /></svg> },
  { n: 3, title: 'Send Outreach', desc: 'Reach out via WhatsApp and email with templates.', icon: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg> },
  { n: 4, title: 'Track & Convert', desc: 'Manage, follow up and turn leads into business.', icon: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="20" x2="18" y2="10" /><line x1="12" y1="20" x2="12" y2="4" /><line x1="6" y1="20" x2="6" y2="14" /></svg> },
];

export function PageHead({ pill, title, children }) {
  return (
    <div className="lp-page-head">
      <span className="lp-sec-pill">{pill}</span>
      <h1>{title}</h1>
      <p>{children}</p>
    </div>
  );
}

export function FeatureGrid() {
  return (
    <div className="lp-feat-grid">
      {FEATURES.map((f) => (
        <div key={f.title} className="lp-feat-card">
          <span className="lp-feat-ico" style={{ background: f.bg, color: f.color }} aria-hidden="true">{f.icon}</span>
          <h3>{f.title}</h3>
          <p>{f.desc}</p>
        </div>
      ))}
    </div>
  );
}

export function CtaBand({ goView }) {
  return (
    <div className="lp-mid-cta">
      <div className="lp-mid-cta-inner">
        <div>
          <h3>Ready to grow your business with Lead Finder?</h3>
          <p>Create your free workspace and start finding quality leads today.</p>
        </div>
        <button type="button" className="lp-btn-white" onClick={() => goView('register')}>Create Free Workspace →</button>
      </div>
    </div>
  );
}
