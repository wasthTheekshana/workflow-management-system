# New Build Log

Every new development on the Workflow Management System is recorded here, newest first, with its status.

**Status:** ✅ Done (built and tested) · 🔄 In progress · ⏳ Planned · ⚠️ Known issue

## Summary

| # | Development | Status | Date |
|---|---|---|---|
| 1 | Only involved people can open a document | ✅ Done | 2026-12-24 |
| 2 | Compare Revisions works for Word files | ✅ Done | 2026-12-24 |
| 3 | Resubmitting an edited rich-text document works | ✅ Done | 2026-12-24 |
| 4 | Editing a workflow no longer changes running documents | ✅ Done | 2026-12-24 |
| 5 | Two people acting at the same time is safe | ✅ Done | 2026-12-24 |
| 6 | Admins can manage roles and deactivate users | ✅ Done | 2026-12-24 |

Not committed or deployed yet.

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
| An online Word edit saved just after approval is still added as a new version | A document can change after someone approved it |
| Resubmitting a document does not notify the first approver | They only see it if they check My Tasks |
| Resubmit can be used more than once on the same document | Duplicate documents |
| Reassign has no effect on "all must approve" / "any can approve" stages | The new person cannot approve |
| Admins see an Approve button on those stages but the server refuses it | Confusing error |
| My Tasks loads every running document in the company | Slows down as usage grows |

## Planned next ⏳

| Development | Status |
|---|---|
| Leave delegation (out of office) | ⏳ Planned |
| Reminders and escalation, working-hours SLA | ⏳ Planned |
| Mobile-friendly redesign (spec: `docs/superpowers/specs/2026-10-06-ui-redesign-design.md`) | ⏳ Planned |
| Request forms with custom fields | ⏳ Planned |
| Conditional routing (for example, by amount) | ⏳ Planned |
