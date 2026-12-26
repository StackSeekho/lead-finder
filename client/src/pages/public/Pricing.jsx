import { PageHead } from './shared.jsx';

export default function Pricing({ goView }) {
  return (
    <>
      <PageHead pill="Simple &amp; Transparent Pricing" title="Choose a plan that fits your business">
        Start free, then scale as you grow. No hidden charges.
      </PageHead>
      <section className="lp-section">
        <div className="lp-pricing-grid">
          <div className="lp-price-card">
            <h3>Starter</h3>
            <p className="lp-price-sub">Perfect for individual professionals</p>
            <div className="lp-price-amt">₹299<span>/month</span></div>
            <ul className="lp-price-list">
              <li><span className="lp-price-check">✓</span> Up to 1,000 leads / month</li>
              <li><span className="lp-price-check">✓</span> WhatsApp &amp; Email outreach</li>
              <li><span className="lp-price-check">✓</span> Basic automation</li>
            </ul>
            <button type="button" className="btn" style={{ width: '100%' }} onClick={() => goView('register')}>Start Free Trial</button>
          </div>

          <div className="lp-price-card popular">
            <span className="lp-popular-pill">Most Popular</span>
            <h3>Growth</h3>
            <p className="lp-price-sub">Ideal for small teams &amp; growing businesses</p>
            <div className="lp-price-amt">₹499<span>/month</span></div>
            <ul className="lp-price-list">
              <li><span className="lp-price-check">✓</span> Up to 5,000 leads / month</li>
              <li><span className="lp-price-check">✓</span> Advanced automation &amp; follow-ups</li>
              <li><span className="lp-price-check">✓</span> Sales pipeline &amp; analytics</li>
            </ul>
            <button type="button" className="btn primary" style={{ width: '100%', background: 'linear-gradient(135deg, #7c3aed, #6d28d9)', borderColor: '#6d28d9' }} onClick={() => goView('register')}>Start Free Trial</button>
          </div>

          <div className="lp-price-card">
            <h3>Professional</h3>
            <p className="lp-price-sub">For sales teams and agencies</p>
            <div className="lp-price-amt">₹999<span>/month</span></div>
            <ul className="lp-price-list">
              <li><span className="lp-price-check">✓</span> Up to 15,000 leads / month</li>
              <li><span className="lp-price-check">✓</span> Multi-source lead discovery</li>
              <li><span className="lp-price-check">✓</span> Team, roles &amp; advanced reports</li>
            </ul>
            <button type="button" className="btn" style={{ width: '100%' }} onClick={() => goView('register')}>Start Free Trial</button>
          </div>
        </div>
      </section>
    </>
  );
}
