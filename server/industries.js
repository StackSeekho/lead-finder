export const INDUSTRIES = [
  {
    id: 'real-estate',
    name: 'Real Estate & Property',
    defaultType: 'real estate agent',
    types: ['real estate agent', 'property dealer', 'real estate consultant', 'builder', 'property management'],
  },
  {
    id: 'manufacturing',
    name: 'Manufacturing & Wholesale',
    defaultType: 'industrial manufacturer',
    types: ['industrial manufacturer', 'packaging supplier', 'machinery dealer', 'chemical supplier', 'textile wholesaler'],
  },
  {
    id: 'it-saas',
    name: 'IT Services & SaaS',
    defaultType: 'software company',
    types: ['software company', 'digital marketing agency', 'web development agency', 'IT consultant', 'managed service provider'],
  },
  {
    id: 'construction',
    name: 'Construction & Interiors',
    defaultType: 'interior designer',
    types: ['interior designer', 'architect', 'civil contractor', 'building material supplier', 'modular kitchen dealer'],
  },
  {
    id: 'healthcare',
    name: 'Healthcare & Clinics',
    defaultType: 'dental clinic',
    types: ['dental clinic', 'diagnostic centre', 'physiotherapy clinic', 'pharmacy', 'medical equipment supplier'],
  },
  {
    id: 'education',
    name: 'Education & Coaching',
    defaultType: 'coaching centre',
    types: ['coaching centre', 'training institute', 'preschool', 'study abroad consultant', 'skill academy'],
  },
  {
    id: 'finance-legal',
    name: 'Finance, Tax & Legal',
    defaultType: 'chartered accountant',
    types: ['chartered accountant', 'tax consultant', 'law firm', 'insurance agent', 'loan DSA'],
  },
  {
    id: 'retail-ecommerce',
    name: 'Retail & E-commerce',
    defaultType: 'electronics store',
    types: ['electronics store', 'furniture showroom', 'jewellery store', 'apparel wholesaler', 'D2C brand'],
  },
  {
    id: 'logistics',
    name: 'Logistics & Transport',
    defaultType: 'logistics company',
    types: ['logistics company', 'packers and movers', 'freight forwarder', 'warehouse provider', 'fleet operator'],
  },
  {
    id: 'hospitality',
    name: 'Hospitality & Events',
    defaultType: 'catering service',
    types: ['catering service', 'event planner', 'boutique hotel', 'banquet hall', 'travel agency'],
  },
];

export const ALL_BUSINESS_TYPES = [...new Set(INDUSTRIES.flatMap((i) => i.types))];

export function defaultTemplatesForUser(industryName = 'Business') {
  return [
    [
      'First outreach (English)',
      'whatsapp',
      '',
      "Hi {name}, I'm {my_name}. Quick question: how are you currently managing incoming inquiries and follow-ups at your business?\n\n" +
        `We help ${industryName.toLowerCase()} teams in {city} capture leads in one place and follow up on time so no prospect slips through.\n\n` +
        'Would a quick 10-minute walkthrough this week be useful?',
      0,
    ],
    [
      'First outreach (Hinglish)',
      'whatsapp',
      '',
      'Namaste {name}, main {my_name}. Ek quick sawal tha: aap abhi apne naye inquiries aur client follow-ups kaise track karte ho?\n\n' +
        'Hum {city} mein businesses ko saare leads ek jagah manage karne aur timely WhatsApp follow-ups mein help karte hain.\n\n' +
        'Kya is week 10 minute ka demo dikha sakta hoon?',
      0,
    ],
    [
      'Follow-up after 2 days',
      'whatsapp',
      '',
      "Hi {name}, just following up on my earlier note. Let me know if you'd like to see how teams in {city} are using this to close more inquiries.",
      1,
    ],
    [
      'Introductory email',
      'email',
      'Quick question regarding {city} inquiries',
      "Hi {name},\n\nI'm {my_name}. I noticed your work in {city} and wanted to reach out briefly.\n\n" +
        `We work with ${industryName.toLowerCase()} businesses to streamline lead tracking and follow-ups without complex spreadsheets.\n\n` +
        'Would you be open to a 10-minute call this week?\n\nBest,\n{my_name}\n\nIf you prefer not to hear from me, just reply "unsubscribe".',
      0,
    ],
  ];
}
