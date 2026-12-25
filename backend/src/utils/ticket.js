// The number people know a document by, for example WF-000123.
function formatTicket({ ticket_number: ticketNumber }) {
  return `WF-${String(ticketNumber).padStart(6, '0')}`;
}

module.exports = { formatTicket };
