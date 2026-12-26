import { useState } from 'react';

const MENU = [
  { view: 'home', href: '#/', label: 'Home' },
  { view: 'features', href: '#/features', label: 'Features' },
  { view: 'solutions', href: '#/solutions', label: 'Solutions' },
  { view: 'pricing', href: '#/pricing', label: 'Pricing' },
  { view: 'integrations', href: '#/integrations', label: 'Integrations' },
  { view: 'how-it-works', href: '#/how-it-works', label: 'How It Works' },
];

// These links have no page yet. Without this, "#footer" would route to Home.
const stay = (e) => e.preventDefault();

// Header and footer around every logged-out page.
export default function PublicLayout({ view, goView, children }) {
  const [open, setOpen] = useState(false);
  const [newsEmail, setNewsEmail] = useState('');
  const [newsMsg, setNewsMsg] = useState('');

  return (
    <div className="lp-page">
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <a href="#/" className="brand-row" style={{ border: 0, padding: 0, margin: 0, textDecoration: 'none' }}>
            <div className="brand-mark" style={{ background: 'linear-gradient(135deg, #7c3aed, #5b21b6)' }}>LF</div>
            <div className="brand-text">
              <strong style={{ color: '#0f172a', fontSize: 16 }}>Lead Finder</strong>
            </div>
          </a>

          <nav id="lp-menu" className={`lp-links ${open ? 'open' : ''}`} aria-label="Primary">
            {MENU.map((m) => (
              <a key={m.view} href={m.href} className={view === m.view ? 'on' : ''} aria-current={view === m.view ? 'page' : undefined}
                onClick={() => setOpen(false)}>{m.label}</a>
            ))}
          </nav>

          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="btn small" onClick={() => goView('login')}>Sign in</button>
            <button type="button" className="btn small primary" style={{ background: 'linear-gradient(135deg, #7c3aed, #6d28d9)', borderColor: '#6d28d9' }} onClick={() => goView('register')}>Create Workspace</button>
            <button type="button" className="btn small lp-menu-btn" aria-expanded={open} aria-controls="lp-menu" onClick={() => setOpen((v) => !v)}>
              {open ? 'Close' : 'Menu'}
            </button>
          </div>
        </div>
      </header>

      {children}

      <footer className="lp-footer" id="footer">
        <div className="lp-footer-inner">
          <div>
            <div className="brand-row" style={{ border: 0, padding: 0, margin: '0 0 12px' }}>
              <div className="brand-mark" style={{ background: 'linear-gradient(135deg, #7c3aed, #5b21b6)' }}>LF</div>
              <div className="brand-text">
                <strong style={{ color: '#fff', fontSize: 16 }}>Lead Finder</strong>
              </div>
            </div>
            <p style={{ fontSize: 12.5, color: 'rgba(226,232,240,0.72)', lineHeight: 1.55, margin: 0 }}>
              Multi-source lead generation &amp; outreach platform for Indian businesses.
            </p>
            <div className="lp-socials" aria-label="Social links">
              <a href="#footer" onClick={stay} className="lp-social-ico" aria-label="YouTube">▶</a>
              <a href="#footer" onClick={stay} className="lp-social-ico" aria-label="Instagram">IG</a>
              <a href="#footer" onClick={stay} className="lp-social-ico" aria-label="LinkedIn">in</a>
              <a href="#footer" onClick={stay} className="lp-social-ico" aria-label="X">𝕏</a>
              <a href="#footer" onClick={stay} className="lp-social-ico" aria-label="Facebook">f</a>
            </div>
          </div>

          <div>
            <h4>Product</h4>
            <ul className="lp-footer-links">
              <li><a href="#/features">Features</a></li>
              <li><a href="#/pricing">Pricing</a></li>
              <li><a href="#/integrations">Integrations</a></li>
              <li><a href="#/how-it-works">Roadmap</a></li>
            </ul>
          </div>

          <div>
            <h4>Solutions</h4>
            <ul className="lp-footer-links">
              <li><a href="#/solutions">Real Estate</a></li>
              <li><a href="#/solutions">Manufacturing</a></li>
              <li><a href="#/solutions">IT &amp; SaaS</a></li>
              <li><a href="#/solutions">Healthcare</a></li>
              <li><a href="#/solutions">More Industries</a></li>
            </ul>
          </div>

          <div>
            <h4>Resources</h4>
            <ul className="lp-footer-links">
              <li><a href="#/how-it-works">How It Works</a></li>
              <li><a href="#/features">Help Center</a></li>
              <li><a href="#/features">Blogs</a></li>
              <li><a href="#/solutions">Case Studies</a></li>
            </ul>
          </div>

          <div>
            <h4>Company</h4>
            <ul className="lp-footer-links">
              <li><a href="#footer" onClick={stay}>About Us</a></li>
              <li><a href="#/register">Contact Us</a></li>
            </ul>
          </div>

          <div>
            <h4>Stay Updated</h4>
            <p style={{ fontSize: 12.5, color: 'rgba(226,232,240,0.72)', margin: 0 }}>
              Get product updates, lead gen tips and new features.
            </p>
            <form
              className="lp-news-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (!newsEmail.trim()) return;
                setNewsMsg('Thanks! You are subscribed.');
                setNewsEmail('');
              }}
            >
              <input type="email" value={newsEmail} onChange={(e) => setNewsEmail(e.target.value)} placeholder="Enter your email" aria-label="Email address" />
              <button type="submit" className="lp-news-btn" aria-label="Subscribe">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg>
              </button>
            </form>
            {newsMsg && <div style={{ fontSize: 11.5, color: '#86efac', marginTop: 6 }}>{newsMsg}</div>}
          </div>
        </div>

        <div className="lp-footer-bottom">
          <span>© 2026 Lead Finder. All rights reserved.</span>
          <div className="lp-footer-legal">
            <a href="#/privacy">Privacy Policy</a>
            <a href="#/terms">Terms of Service</a>
            <a href="#/refunds">Refund Policy</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
