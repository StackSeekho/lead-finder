import { Fragment } from 'react';
import { CtaBand, PageHead, STEPS } from './shared.jsx';

const DAY = [
  ['Search', 'At the time you choose, Auto-Pilot searches your sources for the next localities on your list.'],
  ['Save', 'New businesses are saved and scored. Ones you already have are skipped.'],
  ['Send', 'Emails and WhatsApp messages go out spread over your sending hours. You can approve them first.'],
  ['Report', 'You get a summary of what was sent, and an alert when a lead replies.'],
];

export default function HowItWorks({ goView }) {
  return (
    <>
      <PageHead pill="How It Works" title="Get started in 4 simple steps">
        Go from setup to qualified leads in just a few minutes.
      </PageHead>
      <section className="lp-section">
        <div className="lp-steps">
          {STEPS.map((s, idx) => (
            <Fragment key={s.n}>
              <div className="lp-step">
                <div className="lp-step-ico-wrap">
                  <span className="lp-step-num">{s.n}</span>
                  {s.icon}
                </div>
                <h3>{s.title}</h3>
                <p>{s.desc}</p>
              </div>
              {idx < STEPS.length - 1 && <div className="lp-step-arr" aria-hidden="true">→</div>}
            </Fragment>
          ))}
        </div>
      </section>
      <section className="lp-section lp-section-tight">
        <div className="lp-int-group">
          <div>
            <h2>Then it runs every day</h2>
            <p>Once Auto-Pilot and outreach are turned on, this is a normal day.</p>
          </div>
          <dl>
            {DAY.map(([title, desc]) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd>{desc}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
      <CtaBand goView={goView} />
    </>
  );
}
