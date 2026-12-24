# New Build Log

Every new development on the Workflow Management System is recorded here, newest first, with its status.

**Status:** ✅ Done (built and tested) · 🔄 In progress · ⏳ Planned · ⚠️ Known issue

## Summary

| # | Development | Status | Date |
|---|---|---|---|
| 11 | Nobody approves a version they have not seen | ✅ Done | 2026-12-24 |
| 10 | Leaving a role or group also gives back claimed documents | ✅ Done | 2026-12-24 |
| 9 | Compare Revisions is safe against oversized files | ✅ Done | 2026-12-24 |
| 8 | Online Word edits are really saved | ✅ Done | 2026-12-24 |
| 7 | A document cannot change after it is approved | ✅ Done | 2026-12-24 |
| 1 | Only involved people can open a document | ✅ Done | 2026-12-24 |
| 2 | Compare Revisions works for Word files | ✅ Done | 2026-12-24 |
| 3 | Resubmitting an edited rich-text document works | ✅ Done | 2026-12-24 |
| 4 | Editing a workflow no longer changes running documents | ✅ Done | 2026-12-24 |
| 5 | Two people acting at the same time is safe | ✅ Done | 2026-12-24 |
| 6 | Admins can manage roles and deactivate users | ✅ Done | 2026-12-24 |

All of these are committed on branch `fix/core-workflow-fixes`. Nothing is deployed yet.

---

## Build 2: Online editing (2026-12-24)

### 7. A document cannot change after it is approved ✅
- **Before:** OnlyOffice sends its file up to about 25 seconds after the editor closes. That file was added even if the document had been approved, cancelled or sent back meanwhile. After approving, the editor also stayed open for typing.
- **Now:** Forward, Send Back, Reject, Release and Reassign first save what was typed online and wait for it (usually 1 to 2 seconds), so the approved document contains the last edits. "Upload new version" does the same.
- **If the edits cannot be saved,** the action is refused with a clear message instead of losing them.
- **Edits that arrive too late** (for example from an old tab) are never added. The audit log shows `late_edit_refused` and the person gets a notification. The refused text itself is not kept.
- **On the page:** the buttons wait while typing is still being sent, and the editor switches to view-only after the decision.
- **Behaviour to know:** if OnlyOffice is down while someone has a document open in the editor, that document cannot be approved until OnlyOffice is back (4 hours at most).
- **Where:** `editSessionService.js`, `onlineEditService.js`, `documentServerClient.js`, migration `027`.

### 8. Online Word edits are really saved ✅
- **Before:** the API did not understand the signed message of the real OnlyOffice server. It answered "OK" and saved nothing, so edits to documents and templates made in the browser were lost. The older tests used a different message format and did not notice.
- **Now:** both formats are read. Checked with real OnlyOffice servers, `latest` and 8.2.3.
- **Also:** the API now talks to OnlyOffice over the private Docker network (`ONLYOFFICE_INTERNAL_URL`, already set in both compose files).
- **Where:** `backend/src/routes/filesCallback.js`.

### 9. Compare Revisions is safe against oversized files ✅
- **Before:** a small, specially made Word file could unpack to a huge size and use up the server's memory.
- **Now:** unpacking stops at 100 MB, whatever size the file claims to be.

### 10. Leaving a role or group also gives back claimed documents ✅
- **Before:** someone removed from a role or group could still approve documents they had already claimed.
- **Now:** those documents return to the role or group. This also applies when their group level changes. A document an admin assigned to them in person stays with them.

### 11. Nobody approves a version they have not seen ✅
- If someone else changed the document after the page was opened, the decision is refused and the page shows the new version.
- An admin can always reassign or release a document, even if the current person's online edits cannot be saved. The audit log then shows `online_edits_not_saved`.
- Someone who is being removed from a group or deactivated can no longer claim a document at that same moment.

### Before deploying
- Migration `027` runs automatically when the API container starts.
- After deploying, do step 4 in `deploy/DEPLOY.md` (edit online, save, reopen).

---

## Build 1: Core fixes (2026-12-24)

### 1. Only involved people can open a document ✅
- **Before:** any logged-in user in the company with the link could open or download any document, and add attachments to it.
- **Now:** access is limited to administrators, the submitter, anyone who has acted on the document, whoever claimed it or had it reassigned to them, and the people assigned to the current stage (for a closed document, the stage where it ended). Group levels are respected.
- **Where:** `backend/src/services/instanceAccessService.js`, applied to every `/instances/:id` route in `backend/src/routes/instances.js`.

### 2. Compare Revisions works for Word files ✅
- **Before:** it always said "No Differences Detected" for `.docx` files.
- **Now:** it reads the text of each version and shows what changed. A file it cannot read gives a clear error, never "no differences". Long documents compare within seconds.
- **Limit:** compares text only, not formatting, images, headers or footers.
- **Where:** `documentTextService.js`, `documentDiffService.js`. New libraries: `mammoth`, `diff`.

### 3. Resubmitting an edited rich-text document works ✅
- **Before:** it failed with a server error and left a half-created workflow behind.
- **Now:** the edited content is carried into the new document.

### 4. Editing a workflow no longer changes running documents ✅
- **Before:** changing a stage changed the approver or rules of documents already in progress.
- **Now:** running documents keep the stages they started with; new and resubmitted documents use the edited workflow. Analytics still reports both under one workflow.
- **Behaviour change:** editing a stage no longer moves running documents to a new approver. Use **All Instances → Reassign** for that.
- **Where:** `workflowTemplateService.js`, migration `025`.

### 5. Two people acting at the same time is safe ✅
- **Before:** three people could all "claim" the same document, a document could be approved and rejected at once, and a double-click could approve two stages.
- **Now:** actions on one document are handled one at a time and saved completely or not at all. Acting from an out-of-date page asks the user to check again.
- **Where:** `workflowInstanceService.js`.

### 6. Admins can manage roles and deactivate users ✅
- **Roles page:** create, rename, delete, and add or remove members. A role used by a workflow cannot be deleted.
- **Users page:** Deactivate / Reactivate. The person is signed out immediately, cannot log in, and cannot be given new work.
- **Documents keep moving:** what they had claimed returns to the group, and "everyone must approve" stages stop waiting for them. The admin is told how many documents only that person could act on.
- **Where:** `roleService.js`, `userService.js`, `middleware/auth.js`, `RolesPage.tsx`, `RoleDetailPage.tsx`, `UsersPage.tsx`, migration `026`.

### Also fixed
- Comment notifications to an unclaimed group were sent to an invalid address, so nobody received them.

### Before deploying
- Migrations `025` and `026` run automatically when the API container starts. Back up the database first.
- Run `npm install` in `backend` (three new packages).

---

## Known issues found, not fixed yet ⚠️

| Issue | Effect |
|---|---|
| Resubmitting a document does not notify the first approver | They only see it if they check My Tasks |
| Resubmit can be used more than once on the same document | Duplicate documents |
| Reassign has no effect on "all must approve" / "any can approve" stages | The new person cannot approve |
| Admins see an Approve button on those stages but the server refuses it | Confusing error |
| My Tasks loads every running document in the company | Slows down as usage grows |
| Removing the last person who has not approved from an "all must approve" group does not move the document on (seen in the code, not tested) | The document can get stuck |
| An editor left open for more than 4 hours can no longer save | Edits typed after that are lost |

## Planned next ⏳

| Development | Status |
|---|---|
| Leave delegation (out of office) | ⏳ Planned |
| Reminders and escalation, working-hours SLA | ⏳ Planned |
| Mobile-friendly redesign (spec: `docs/superpowers/specs/2026-10-06-ui-redesign-design.md`) | ⏳ Planned |
| Request forms with custom fields | ⏳ Planned |
| Conditional routing (for example, by amount) | ⏳ Planned |
