import { COMPANY } from './company.js';
import { PageHead } from './shared.jsx';

const LABELS = {
  effectiveDate: 'effective date',
  legalName: 'legal business name',
  address: 'postal address',
  supportEmail: 'support email',
  grievanceOfficer: 'grievance officer name',
  courtCity: 'city',
  hostingProvider: 'hosting provider and country',
};

// A value from company.js, highlighted until the draft has been reviewed.
function V({ k }) {
  const value = COMPANY[k];
  if (!value) return <mark className="lp-fill">[{LABELS[k] || k}]</mark>;
  return COMPANY.reviewed ? value : <mark className="lp-fill">{value}</mark>;
}

function LegalPage({ title, intro, children }) {
  return (
    <div className="lp-legal-wrap">
      <PageHead pill="Legal" title={title}>{intro}</PageHead>
      <article className="lp-legal">
        {!COMPANY.reviewed && (
          <div className="lp-draft" role="note">
            <strong>Draft, not in force yet.</strong> Highlighted text still has to be filled in or confirmed, and a lawyer should review this page.
          </div>
        )}
        <p>Effective from <V k="effectiveDate" />.</p>
        {children}
        <h2>Contact</h2>
        <p><V k="legalName" />, <V k="address" />. Email: <V k="supportEmail" />.</p>
        <p className="lp-legal-more">
          <a href="#/terms">Terms of Service</a>
          <a href="#/privacy">Privacy Policy</a>
          <a href="#/refunds">Refund Policy</a>
        </p>
      </article>
    </div>
  );
}

const Out = ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;

export function Terms() {
  return (
    <LegalPage title="Terms of Service" intro="The rules for using Lead Finder.">
      <p>
        These terms are an agreement between you and <V k="legalName" /> ("we", "us"), which runs Lead Finder. By creating a workspace you accept them.
        If you sign up for a company, you confirm that you are allowed to accept them on its behalf.
      </p>

      <h2>1. What Lead Finder does</h2>
      <p>
        Lead Finder helps you search for businesses in public directories and data services, save them as leads, and contact them by email and WhatsApp
        from your own accounts. Some features depend on other companies' services and may change or stop if those services do.
      </p>

      <h2>2. Your account</h2>
      <ul>
        <li>You must be at least 18 and give correct details.</li>
        <li>Keep your password private. You are responsible for what happens in your workspace, including what your team members do.</li>
        <li>Tell us quickly if you think someone else has access.</li>
      </ul>

      <h2>3. Contacting leads</h2>
      <p>You choose who is contacted and what is sent, and messages go out in your name. You agree to:</p>
      <ul>
        <li>follow the laws that apply to you, including India's rules on commercial communication, data protection and spam;</li>
        <li>contact people only about business matters relevant to them, and say honestly who you are;</li>
        <li>keep a way to opt out in your messages, and stop when someone asks;</li>
        <li>follow the rules of WhatsApp, Meta, your email provider and the directories you search.</li>
      </ul>
      <p>You may not use Lead Finder for fraud, harassment, illegal products, malware, or messages that pretend to be from someone else.</p>

      <h2>4. WhatsApp</h2>
      <p>
        You can connect the official WhatsApp Cloud API or link your own phone by QR code. Linking a phone is not an official WhatsApp method for
        automated messages, and <strong>WhatsApp may restrict or ban the number</strong>. If you use it, you accept that risk.
      </p>

      <h2>5. Google Maps and other sources</h2>
      <p>
        Google Maps features are also covered by the <Out href="https://maps.google.com/help/terms_maps/">Google Maps/Google Earth Additional Terms of Service</Out> and
        the <Out href="https://policies.google.com/privacy">Google Privacy Policy</Out>. Lead details come from third parties. We don't promise that they are
        complete, current or correct.
      </p>

      <h2>6. AI-written text</h2>
      <p>If you use AI opening lines, the text is written by an AI model and can be wrong. Check it before you send it. You are responsible for what you send.</p>

      <h2>7. Your data and your keys</h2>
      <p>
        The leads, notes and templates you add stay yours. You allow us to store and process them to run the service, as described in
        the <a href="#/privacy">Privacy Policy</a>. If you add your own API keys, the provider bills you directly.
      </p>

      <h2>8. Plans and payment</h2>
      <p>
        Plans, prices and limits are listed on the <a href="#/pricing">Pricing page</a>. We will tell you at least <V k="priceNotice" /> before a price
        increase affects you. Refunds are covered by the <a href="#/refunds">Refund Policy</a>.
      </p>

      <h2>9. Suspension and ending</h2>
      <p>
        You can stop using Lead Finder at any time, and export your leads as CSV first. We may suspend or close a workspace that breaks these terms,
        puts others at risk or isn't paid for. Where we reasonably can, we will warn you first.
      </p>

      <h2>10. Our responsibility</h2>
      <p>
        We provide Lead Finder "as is". We don't promise a number of leads, replies or sales, or that the service will never be interrupted. As far as the
        law allows, we are not liable for indirect losses such as lost profit or a blocked phone number or mailbox, and our total liability is limited to
        what you paid us in the 12 months before the claim. Nothing here limits liability that the law doesn't allow us to limit.
      </p>

      <h2>11. Changes and disputes</h2>
      <p>
        If we make an important change to these terms, we will tell you by email or in the app before it applies. These terms follow the laws of India,
        and the courts of <V k="courtCity" /> handle any dispute.
      </p>
    </LegalPage>
  );
}

export function Privacy() {
  return (
    <LegalPage title="Privacy Policy" intro="What data Lead Finder keeps, why, and who else receives it.">
      <p>
        Lead Finder is run by <V k="legalName" />. We decide how your account data is used. For the leads in a workspace, the customer who owns the workspace
        decides who is saved and contacted, and we process that data for them.
      </p>

      <h2>1. What we keep</h2>
      <h3>About you and your team</h3>
      <ul>
        <li>Name, email, phone number, company, industry, target city and profile picture.</li>
        <li>Your password, stored only as a scrambled hash that we can't read back.</li>
        <li>API keys, mailbox passwords and WhatsApp credentials you add. These are encrypted. If you link a phone by QR code, we also keep the WhatsApp session files on our server.</li>
        <li>Daily usage counts. Your IP address is used for a short time to limit repeated login and password-reset attempts.</li>
      </ul>
      <h3>About leads</h3>
      <ul>
        <li>Business name, contact person, job title, phone, email, city, area, website domain, score, notes and status.</li>
        <li>Your search history, including the results each search returned.</li>
        <li>Messages sent, delivery status and replies. For email replies we keep the subject. For WhatsApp we keep the text of the conversation with each lead, including messages you send them from a linked phone. We don't keep photos, voice messages or files.</li>
        <li>A do-not-contact list of people who opted out.</li>
      </ul>

      <h2>2. Where lead data comes from</h2>
      <p>
        Google Maps, IndiaMART, TradeIndia, Justdial, Sulekha and LinkedIn listings, Apollo.io, Hunter.io, businesses' own public websites, and details our
        customers type in or import.
      </p>

      <h2>3. Your mailbox and WhatsApp</h2>
      <p>
        If you turn on email reply tracking, we check new messages in your inbox to find replies from your leads. If you connect WhatsApp, we check
        incoming messages, and messages sent from a linked phone, to show your conversations with leads in the inbox. Messages that don't match a lead are ignored and not saved.
      </p>

      <h2>4. Why we use data</h2>
      <p>To run the service, send the messages you set up, tell you about replies, keep accounts safe, and answer support requests. We don't sell personal data.</p>

      <h2>5. Who else receives data</h2>
      <p>Only what each feature needs, and only when it is used:</p>
      <ul>
        <li><strong>Google</strong> (Places API): your search terms and place IDs. Our pages also load a font from Google, which sees your IP address. See the <Out href="https://policies.google.com/privacy">Google Privacy Policy</Out>.</li>
        <li><strong>Serper.dev</strong> and <strong>Apollo.io</strong>: your search terms.</li>
        <li><strong>Hunter.io</strong>: the lead's website domain.</li>
        <li><strong>Anthropic</strong> (AI opening lines): your name, company and what you sell, plus the lead's name, role, business type, location, listing notes and public website text. Phone numbers and email addresses from the lead's record are not included.</li>
        <li><strong>WhatsApp / Meta</strong> and <strong>your email provider</strong>: the messages you send and who receives them.</li>
        <li><strong>Your webhook address</strong>, if you set one: lead, reply and status events.</li>
        <li><strong>Our hosting provider</strong>: <V k="hostingProvider" />.</li>
      </ul>
      <p>Some of these companies process data outside India. We may also share data when the law requires it.</p>

      <h2>6. Cookies</h2>
      <p>
        We use one cookie, <code>lf_sid</code>, to keep you signed in for up to 14 days. Your browser also remembers your colour theme. We don't use
        advertising or analytics cookies.
      </p>

      <h2>7. How long we keep it</h2>
      <p>
        We keep workspace data until you delete it or close your account. You can delete leads and search history in the app. To close your account, email us and we
        will delete its data within <V k="deletionTime" />, except what the law requires us to keep.
      </p>

      <h2>8. Your rights</h2>
      <p>
        Under Indian law, including the Digital Personal Data Protection Act, 2023 as it comes into force, you can ask to see, correct or delete your personal
        data, withdraw consent, and complain. Email us and we will answer within <V k="replyTime" />.
      </p>
      <p>
        <strong>Did a Lead Finder customer contact you?</strong> On WhatsApp, reply "STOP". By email, reply with "Unsubscribe" as the subject.
        You can also email us with your phone number or email address, and we will pass your request to the customer or act on it ourselves.
      </p>

      <h2>9. Security</h2>
      <p>
        We encrypt saved credentials, hash passwords and keep each workspace's data separate. No system is perfectly safe. If a breach affects your personal
        data, we will tell you and the authorities as the law requires.
      </p>

      <h2>10. Children and changes</h2>
      <p>Lead Finder is for businesses and not for anyone under 18. If we make an important change to this policy, we will tell you by email or in the app.</p>

      <h2>11. Grievance officer</h2>
      <p><V k="grievanceOfficer" />, <V k="supportEmail" />.</p>
    </LegalPage>
  );
}

export function Refunds() {
  return (
    <LegalPage title="Refund Policy" intro="When you can get your money back, and how to ask.">
      <h2>1. Free trial</h2>
      <p>New workspaces get a 7-day free trial. You don't need a card, and you aren't charged unless you choose a paid plan.</p>

      <h2>2. Cancelling</h2>
      <p>You can cancel a paid plan at any time. It stays active until the end of the period you paid for, and you aren't charged again.</p>

      <h2>3. When we refund</h2>
      <ul>
        <li><strong>First payment:</strong> a full refund if you ask within <V k="refundWindow" /> of your first payment for a plan.</li>
        <li><strong>Charged by mistake:</strong> a full refund of any duplicate or wrong charge.</li>
        <li><strong>Long outage on our side:</strong> if you couldn't use the service, a refund or credit for the days you lost.</li>
      </ul>

      <h2>4. When we don't refund</h2>
      <ul>
        <li>Renewals, or part of a month after you cancel.</li>
        <li>Fewer leads, replies or sales than you hoped for.</li>
        <li>A workspace closed for breaking the <a href="#/terms">Terms of Service</a>.</li>
        <li>A phone number or mailbox restricted by WhatsApp or your email provider.</li>
        <li>What you paid other companies, such as Google, Meta, Apollo or Anthropic, for your own API keys.</li>
      </ul>
      <p>These limits don't affect refund rights the law gives you.</p>

      <h2>5. How to ask</h2>
      <p>
        Email <V k="supportEmail" /> from your account email with the payment date and amount. Approved refunds go back to the original payment method
        within <V k="refundPayout" />. Your bank may take longer to show it.
      </p>
    </LegalPage>
  );
}
