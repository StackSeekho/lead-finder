// Business details used on the Terms, Privacy and Refund pages.
// An empty value shows on the page as a highlighted [placeholder].
// When every value is filled in and a lawyer has checked the text, set `reviewed` to true:
// that hides the "Draft" notice and the highlights.
export const COMPANY = {
  reviewed: false,
  effectiveDate: '', // e.g. '15 January 2027'
  legalName: '', // the registered business or proprietor name
  address: '', // full postal address
  supportEmail: '',
  grievanceOfficer: '', // name of the person who handles privacy complaints
  courtCity: '', // city whose courts handle disputes
  hostingProvider: '', // company and country where the server runs

  // Suggested values. Change them to what you will actually do.
  refundWindow: '7 days',
  refundPayout: '10 business days',
  deletionTime: '30 days',
  replyTime: '30 days',
  priceNotice: '30 days',
};
