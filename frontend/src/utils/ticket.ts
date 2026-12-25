/** The number people know a document by, for example WF-000123. */
export function formatTicket(ticketNumber: number): string {
  return `WF-${String(ticketNumber).padStart(6, '0')}`;
}
