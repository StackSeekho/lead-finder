import { CtaBand, PageHead } from './shared.jsx';

const GROUPS = [
  {
    title: 'Lead sources',
    desc: 'Search several directories from one place.',
    items: [
      ['Google Maps', 'Local businesses with phone, website, rating and reviews.'],
      ['IndiaMART, TradeIndia', 'Manufacturers, suppliers and wholesalers.'],
      ['Justdial, Sulekha', 'Local service businesses.'],
      ['LinkedIn', 'Companies and decision-makers.'],
      ['Apollo.io', 'B2B contacts with job titles. Needs your Apollo API key.'],
      ['Hunter.io', "Work emails found from a company's domain. Optional API key."],
    ],
  },
  {
    title: 'Messaging',
    desc: 'Send from your own number and your own mailbox.',
    items: [
      ['WhatsApp Cloud API', 'The official Meta API, for approved templates and higher volume.'],
      ['Personal WhatsApp', 'Link your phone by QR code, with a low daily limit.'],
      ['Gmail / Google Workspace', 'Send and track replies with an app password.'],
      ['Zoho, Outlook, Hostinger', 'Ready-made settings for each provider.'],
      ['Any SMTP / IMAP mailbox', 'Enter your own server details.'],
    ],
  },
  {
    title: 'Your other tools',
    desc: 'Pass leads and replies on to the rest of your work.',
    items: [
      ['Webhooks', 'Send new leads, replies and status changes to Zapier, Make, n8n or your CRM.'],
      ['Booking links', 'Put your Cal.com or Calendly link in any message template.'],
      ['Claude AI', 'Writes personal opening lines. Uses an Anthropic API key.'],
      ['CSV', 'Import and export with Excel or Google Sheets.'],
    ],
  },
];

export default function Integrations({ goView }) {
  return (
    <>
      <PageHead pill="Integrations" title="Works with the tools you already use">
        Connect lead sources, WhatsApp, your mailbox and your CRM from the workspace settings.
      </PageHead>
      <div className="lp-section">
        {GROUPS.map((g) => (
          <section key={g.title} className="lp-int-group">
            <div>
              <h2>{g.title}</h2>
              <p>{g.desc}</p>
            </div>
            <dl>
              {g.items.map(([name, desc]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{desc}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <CtaBand goView={goView} />
    </>
  );
}
