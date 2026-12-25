import { t } from '../i18n';

const ACTIONS: Record<string, string> = {
  forward: t('Approved'),
  approval_recorded: t('Approval recorded'),
  reject: t('Rejected'),
  send_back: t('Sent back'),
  claim: t('Claimed'),
  unclaim: t('Released'),
  reassign: t('Reassigned'),
  cancel: t('Cancelled'),
  stage_skipped: t('Stage skipped'),
  add_attachment: t('File added'),
  delete_attachment: t('File deleted'),
  late_edit_refused: t('Late edit not saved'),
  online_edits_not_saved: t('Online edits not saved'),
};

// What the history of a request calls each step.
export const actionLabel = (action: string) => ACTIONS[action] ?? action;

// The system's own notes in the history are stored in English. Everything else
// there was typed by a person and is shown as they wrote it.
const SYSTEM_NOTES: Record<string, string> = {
  late_edit_refused: t('Online edits arrived after this person could no longer change the document, so they were not saved'),
  online_edits_not_saved: t('Open online edits could not be saved before an administrator took the document over'),
};

export const historyNote = (action: string, comment: string | null) => SYSTEM_NOTES[action] ?? comment;

export function statusLabel(status: string): string {
  switch (status) {
    case 'in_progress':
      return t('In progress');
    case 'overdue':
      return t('Overdue');
    case 'completed':
      return t('Completed');
    case 'rejected':
      return t('Rejected');
    case 'cancelled':
      return t('Cancelled');
    default:
      return status;
  }
}
