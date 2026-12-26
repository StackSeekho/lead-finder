import { CtaBand, FeatureGrid, PageHead } from './shared.jsx';

const MORE = [
  ['Duplicate check', 'A lead with the same phone, email or website is never saved twice.'],
  ['Lead score', 'Each lead is scored from 0 to 100, so you can contact the best ones first.'],
  ['Quality filters', 'Find businesses with no website, a low rating or few reviews.'],
  ['Email domain check', "Addresses whose domain can't receive mail are skipped before sending."],
  ['AI opening lines', "Claude reads a lead's website and writes one personal opening line."],
  ['Locality sweep', 'List many localities and Auto-Pilot works through them, a few per run.'],
  ['CSV import and export', 'Bring in leads from Excel or Google Sheets, and export them anytime.'],
  ['Daily summary', 'Get a message with how many emails and WhatsApp messages went out.'],
  ['Reply alerts', 'Get notified when a lead replies to your email or WhatsApp message.'],
];

export default function Features({ goView }) {
  return (
    <>
      <PageHead pill="Key Features" title="Everything you need to find and convert leads">
        A complete lead discovery and outreach platform for Indian businesses.
      </PageHead>
      <section className="lp-section">
        <FeatureGrid />
      </section>
      <section className="lp-section lp-section-tight">
        <div className="lp-sec-head">
          <h2>Also included</h2>
          <p>The details that save time every day.</p>
        </div>
        <dl className="lp-more">
          {MORE.map(([title, desc]) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{desc}</dd>
            </div>
          ))}
        </dl>
      </section>
      <CtaBand goView={goView} />
    </>
  );
}
