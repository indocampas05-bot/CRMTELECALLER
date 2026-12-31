export const NEW_OUTCOMES = [
  'Convey to Management', 'Already Software Using', 'No Need', 'Answering but Not Responded'
];
export const CALL_OUTCOMES = [
  'Answering', 'Not Answering', 'Interested', 'Not Interested', ...NEW_OUTCOMES,
  'Client', 'Demo', 'Quotation', 'Agreement', 'Payment', 'Call Back',
  'No Answer', 'No Incoming', 'Not Reachable / Out of Order', 'Not Existing', 'Converted', 'In Progress'
];
export const INCOMING_OUTCOMES = [
  'Interested', 'Not Interested', 'Client', ...NEW_OUTCOMES, 'Call Back',
  'General Enquiry', 'Existing Customer', 'Wrong Number', 'Personal / Other', 'Missed', 'Rejected'
];
