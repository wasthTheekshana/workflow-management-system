# New Build Log

Every new development on the Workflow Management System is recorded here, newest first, with its status.

**Status:** ✅ Done (built and tested) · 🔄 In progress · ⏳ Planned · ⚠️ Known issue

## Summary

| # | Development | Status | Date |
|---|---|---|---|
| 31 | Login and "Forgot password" no longer show which emails have an account | ✅ Done | 2027-01-01 |
| 30 | Mobile app plan: DOK server first, other servers later | ✅ Documents done, draft for review | 2027-01-01 |
| 29 | Complete document set for the product and the mobile app | ✅ Done, replaced by version 0.2 | 2026-12-26 |
| 28 | Automatic checks on GitHub | ✅ Done | 2026-12-25 |
| 27 | Package security updates | ✅ Done | 2026-12-25 |
| 26 | Changing a password needs the current one | ✅ Done | 2026-12-25 |
| 25 | Sinhala and Tamil | ✅ Done | 2026-12-25 |
| 24 | Electronic signatures | ✅ Done | 2026-12-25 |
| 23 | Approval certificate (PDF) | ✅ Done | 2026-12-25 |
| 22 | Search, filters and Excel export | ✅ Done | 2026-12-25 |
| 21 | Drag-and-drop workflow designer | ✅ Done | 2026-12-25 |
| 20 | Routing by amount or answer | ✅ Done | 2026-12-25 |
| 19 | Seven known problems fixed | ✅ Done | 2026-12-25 |
| 18 | Request forms with custom fields | ✅ Done | 2026-12-25 |
| 17 | People in one office no longer block each other | ✅ Done | 2026-12-25 |
| 16 | Mobile-friendly redesign | ✅ Done | 2026-12-25 |
| 15 | Working-hours deadlines | ✅ Done | 2026-12-25 |
| 14 | Reminders and escalation for late documents | ✅ Done | 2026-12-24 |
| 13 | Documents written in the system open with their text | ✅ Done | 2026-12-24 |
| 12 | Leave cover (out of office) | ✅ Done | 2026-12-24 |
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

Items 1 to 30 are merged into `main`. Newer items are on a branch and not merged yet. Nothing is deployed yet.

---

## Build 17: Login safety (2027-01-01)

### 31. Login and "Forgot password" no longer show which emails have an account ✅
- **Before:** an unknown email got its answer much faster than a wrong password (9 ms against 250 ms in the test). A password sent as a number gave a server error, but only for an email with an account. "Forgot password" answered about 13 ms later for an email with an account. All three told a stranger which emails exist.
- **Now:** both cases do the same work and get the same answer. A password that is not text is refused before the email is looked up. "Forgot password" answers at once and does its work afterwards.
- **Tested:** all 675 backend tests pass. Login measured after the fix: 103 ms for a known email, 98 ms for an unknown one.
- **Where:** `backend/src/utils/password.js`, `authService.js`, `routes/auth.js`. Tests in `auth.test.js` and `passwordReset.test.js`.

---

## Build 16: Mobile app plan (2027-01-01)

### 30. DOK server first, other servers later ✅
- **Before:** the documents said WMS runs only on the DOK server, and never at a customer.
- **Now:** the first release still runs on the DOK server. The Flutter app can connect to other servers from its first version. A customer's own server is a paid option later (phase 5), built after a first order.
- **New in the documents:** decision D-16, requirements FR-MOB-14 and 15, story US-52, test AT-27, risk RISK-10, and the decision records ADR-0013 and ADR-0014. Word and Markdown, version 0.2 (draft).
- **Tested:** the document check found 0 problems, the API file is valid, and the database SQL runs. Not tested: the relay for phone notices, because it does not exist yet.
- **No application code was changed.**
- **Where:** `docs/Workflow-Management-System-Documents-v0.2.zip`. It replaces version 0.1.

---

## Build 15: Document set (2026-12-26)

### 29. Complete document set for the product and the mobile app ✅
- **Now:** version 0.1 (draft) of the Scope, BRD, SRS, requirements, user stories, architecture, HLD, LLD, database design, API file, and the development and deployment guides. Word and Markdown.
- **Covers:** what is built today and what is new (mobile app, second login step, company login, setup of companies, administration log). New parts are marked "New".
- **Tested:** the database SQL, the backup and restore commands and the main rules, with made-up data. Not tested: load, phones and the real server.
- **No application code was changed.**
- **Where:** `docs/Workflow-Management-System-Documents-v0.1.zip`.

---

## Build 14: Security updates and automatic checks (2026-12-25)

### 27. Package security updates ✅
- **Before:** `npm audit` listed 8 packages with warnings in the backend and 7 in the website, 3 of them critical.
- **Now:** none in either.
- **Big version changes:** Vite 8, React Router 7 and Nodemailer 11. All pages, sign-in, navigation, filters and emails were tried again.
- **Node 24** in both Docker images, because Node 20 gets no more security updates.
- **The API image** no longer contains the documents of the developer's own `storage` folder, and the running app cannot change its own code.
- **Stricter emails:** Nodemailer refuses addresses that are not written correctly.

### 28. Automatic checks on GitHub ✅
- **Now:** every pull request runs all backend tests, builds the website and checks that no translation is missing.
- **Every Monday** it looks for packages with new security problems.
- **Where:** `.github/workflows/checks.yml`.

### Before deploying
- Rebuild both images.
- Check that `SMTP_FROM` in the server's `.env` is one correct address, such as `no-reply@company.lk` or `Workflow <no-reply@company.lk>`.

---

## Build 13: Safer password change (2026-12-25)

### 26. Changing a password needs the current one ✅
- **Before:** the Profile page set a new password without asking for the old one. Somebody at a colleague's open screen could change the password, and then sign approvals as that colleague.
- **Now:** the current password is asked first. Wrong tries here and wrong tries while signing count together: after 10, the person has to wait 15 minutes.
- **Where:** `password.js`, `passwordLimit.js`, `userService.js`, `ProfilePage.tsx`.

---

## Build 12: Certificate, signatures and languages (2026-12-25)

### 23. Approval certificate (PDF) ✅
- **Before:** there was no paper to show that a request was approved.
- **Now:** a completed request has a **Download certificate** button. The PDF shows the ticket number, who sent it, the answers, and each approval with the name, the time and the signature.
- **Someone who approved for a colleague on leave** is shown as "on behalf of".
- **In the language of the person who downloads it.** English, Sinhala and Tamil letters are all printed correctly.
- **Limits:** there is no public page to check a certificate, and it is not sealed by a certificate authority.
- **Where:** `certificateService.js`, `pdf.js`.

### 24. Electronic signatures ✅
- **Now:** a workflow stage can be set to **Must sign**. The approver draws a signature, or uses a photo of one, and types their password.
- **A signature can be kept** in the profile, so it is not drawn each time.
- **Send Back cancels** the signatures of the stages that have to be approved again. They stay visible, marked as no longer counting.
- **Safety:** after 10 wrong passwords a person has to wait 15 minutes. Only real PNG pictures of a limited size are accepted.
- **Where:** `signatureService.js`, `signatureImage.js`, `frontend/src/components/signature/`, migration `035`.

### 25. Sinhala and Tamil ✅
- **Now:** every page, message, notification, email and certificate is available in English, Sinhala and Tamil.
- **Choosing:** on the sign-in page or in the account menu. The choice is saved for the person, so their emails and other devices use it too.
- **What people type stays as typed.** Names of document types, stages, groups and questions are not translated.
- **For developers:** write a new text as `t('English text')` and add it to `si.json` and `ta.json`. `npm run check:translations` in `frontend`, and the tests in `backend`, tell which ones are missing. A missing one is shown in English.
- **Still to do:** a Sinhala speaker and a Tamil speaker should read the translations before customers see them.
- **Where:** `backend/src/i18n/`, `frontend/src/i18n/`, migration `036`.

### Before deploying
- Back up the database. Migrations `032` to `036` run automatically when the API container starts.
- Rebuild both images: `backend` has four new packages. Without Docker, run `npm install` in `backend`.

---

## Build 11: Search and Excel export (2026-12-25)

### 22. Search, filters and Excel export ✅
- **Before:** All requests was one long list, and people could only see their own tasks.
- **Now:** **Find requests** lets everyone search the requests they may open, by ticket, name, stage or an answer in the form. Administrators have the same search over the whole company.
- **Filters:** status, document type, who sent it, and dates. The list comes in pages, and the filters stay in the web address, so a search can be shared or bookmarked.
- **Export to Excel** makes a real `.xlsx` file of what the filters show, with a column for each question of the form.
- **Also fixed:** the average time to finish a document in Analytics was always 0.
- **Where:** `instanceSearchService.js`, `xlsx.js`, `RequestsPage.tsx`, migration `034`.

---

## Build 10: Routing and the workflow designer (2026-12-25)

### 20. Routing by amount or answer ✅
- **Before:** every request went through every stage of its workflow.
- **Now:** a stage can be needed **only for some answers**. Example: the Director approves only when Cost is more than LKR 100,000.
- **Questions that can be used:** number, amount of money, choice from a list, and yes or no. A stage can have up to 10 conditions, and either all or at least one of them must be true.
- **The request shows it:** a stage that is not needed is marked with the reason, and the activity list says it was skipped. Send Back offers only stages the request has passed.
- **When in doubt, the stage stays.** If the question was left empty, or was changed or removed later, nobody's approval is skipped by accident.
- **If no stage is needed at all,** the request cannot be sent and the person is told to ask an administrator.
- **Running requests** keep the rules they started with. A resubmitted request follows its new answers.
- **Where:** `stageConditions.js`, `workflowInstanceService.js`, `workflowTemplateService.js`, migration `033`.

### 21. Drag-and-drop workflow designer ✅
- **Before:** stages were a list. They could not be moved or removed, and the number of a stage was typed by hand.
- **Now:** a workflow is drawn as a flow. Drag a Person, Role or Group block into it, drag stages to another place, and press a stage to change it. It works with a mouse, a finger and the keyboard.
- **Nothing changes until Save workflow.** Undo changes goes back. If another administrator saved the same workflow meanwhile, the second one is told and nothing is overwritten.
- **Analytics** follows a stage when it is moved.
- **Where:** `frontend/src/components/workflow/`, `WorkflowTemplateDetailPage.tsx`, `analyticsService.js`.

### Before deploying
- Migration `033` runs automatically when the API container starts.

---

## Build 9: Known problems fixed (2026-12-25)

### 19. Seven known problems fixed ✅
| Before | Now |
|---|---|
| A rejected document could be resubmitted many times | Once only. The old and the new document link to each other |
| Reassign did nothing where several people decide | The administrator chooses who is replaced, or adds one more approver. It counts only for that stage |
| Administrators saw an Approve button that was refused | The server says what each person can do, so only buttons that work are shown |
| My Tasks read every running document in the company | It reads only documents that concern you |
| When the last person who had not approved left the group or role, the document got stuck | It moves on |
| Forward lost text typed in the built-in editor | Forward, Send Back, Reject and Release save it first. If saving fails, nothing is sent and the text stays |
| A Word editor open for more than 4 hours could not save | It can save for 7 days, as long as the person may still change the document |

- **Also fixed:** only an active administrator can save changes to a template from the Word editor.
- **Where:** `stageApproverService.js`, `workflowInstanceService.js`, `dashboardService.js`, `InstanceDetailPage.tsx`, `AdminInstancesPage.tsx`, migration `032`.

---

## Build 8: Request forms (2026-12-25)

### 18. Request forms with custom fields ✅
- **Before:** every request needed a document. For a leave or purchase request, people had to fill in a Word file.
- **Now:** an administrator can give any document type a form. A type can be only a form, only a document, or both.
- **Building a form:** Document types → **Form**. Add questions, put them in order and see a preview. Types of answer: short text, long text, number, amount of money, date, choice from a list, yes or no. Each question can be required and can have a help text.
- **Sending a request:** the form is the Details step of **Start document**, and the answers are shown for review before sending. Problems are marked at the question.
- **Approvers** see the answers under **Request details**, and the first three in My Tasks.
- **After a rejection** the submitter presses **Resubmit**, changes the answers and sends a new request. The old one stays as it was.
- **Changing a form** does not touch requests already sent. Someone filling it in at that moment is told and keeps what they typed.
- **Also fixed:** the first approver is now told about a resubmitted document. The time limit typed for a stage when starting a document was lost; it is now used.
- **Limits:** answers cannot be changed after sending, only by rejecting and resubmitting. There is no question for a file; files are added on the request after sending. There is no search or export by answer.
- **Where:** `requestForm.js`, `documentTypeService.js`, `workflowInstanceService.js`, `frontend/src/components/form/`, `DocumentTypeDetailPage.tsx`, migration `031`.

### Before deploying
- Migration `031` runs automatically when the API container starts. Back up the database first.
- It cannot be undone while there are document types or requests without a document.

---

## Build 7: Request limit (2026-12-25)

### 17. People in one office no longer block each other ✅
- **Before:** the server allowed 300 requests in 15 minutes from one internet address. An office usually shares one address, so about five people with the app open could block each other with "Too many requests".
- **Now:** each signed-in person has their own 1000 requests in 15 minutes. One person cannot use up another's.
- **Signing in:** only wrong passwords count towards the limit of 10 in 15 minutes. Before, the eleventh colleague to sign in at the same time was refused.
- **Word editor:** its server saves and opens everybody's documents from one address. Each document is now counted on its own, so a busy day cannot stop edits from being saved.
- **Protection stays:** visitors who are not signed in, and anyone with a false sign-in, still get 300 for each address, and guessing passwords still stops after 10 wrong tries.
- **Where:** `backend/src/middleware/requestLimit.js`, `backend/src/routes/auth.js`. No migration and no new packages.

---

## Build 6: Mobile-friendly redesign (2026-12-25)

### 16. Mobile-friendly redesign ✅
- **Before:** the pages were made for a computer. On a phone, tables and buttons were cut off or too small.
- **Now:** every page has one new look and works on a phone, a tablet and a computer. The menu is a side bar on a computer and slides out on a phone.
- **On a phone** tables become cards, buttons and fields are large enough to tap, and the decision buttons of a document stay at the bottom of the screen.
- **Questions such as "Delete this role?"** open inside the page, no longer in the browser's own box.
- **Everything from items 1 to 15 is kept.** Roles, Leave and Working hours were made after the redesign began, so they were changed to the new look too.
- **Also fixed:** when a document cannot be loaded because of a connection or server problem, the page says so. Before, it said the document did not exist.
- **Nothing changed on the server:** no migration and no new packages.
- **Where:** `frontend/src/components/ui/` (shared buttons, fields, tables), `frontend/src/components/shell/` (menu and top bar), all pages. Design: `docs/superpowers/specs/2026-10-06-ui-redesign-design.md`.

---

## Build 5: Working-hours deadlines (2026-12-25)

### 15. Working-hours deadlines ✅
- **Before:** a time limit counted every hour. A document sent on Friday afternoon with 24 hours was late on Saturday.
- **Now:** each company can set its working days, the hours of each day, its holidays and its time zone on the new **Working Hours** page (administrators only). Deadlines then skip nights, days off and holidays.
- **It is off until an administrator turns it on.** Until then nothing changes.
- **Limits mean something else once it is on:** 24 hours becomes 3 days of 8 hours. The page says so, and the workflow form shows how many working days a limit is.
- **Running documents follow every change,** so a holiday announced late still counts. The page says how many documents got a new deadline.
- **Reminders** are timed in working hours too, and give the date and time the document is due. Nobody is told twice about a document that was late and still is.
- **Analytics** compares the time spent at a stage in working hours when this is on. The cycle time of whole documents stays in ordinary hours.
- **Limits:** one schedule for the whole company; lunch breaks count as working time; a shift cannot continue past midnight; holidays are typed in by hand.
- **Where:** `workingTime.js`, `workingHoursService.js`, `WorkingHoursPage.tsx`, migration `030`.

### Before deploying
- Migration `030` runs automatically when the API container starts.
- After turning it on, check the time limits in your workflows.

---

## Build 4: Reminders and escalation (2026-12-24)

### 14. Reminders and escalation for late documents ✅
- **Before:** a late document was marked red, but nobody was told.
- **Reminder:** whoever has to act is told when a quarter of the time is left, at most a day before the deadline.
- **Overdue:** they are told again when the deadline has passed. The administrators are told too, or a person chosen on the stage (**Workflows → Edit stage → If it is overdue, tell**).
- **The chosen person** can open the document while it is late, and comment, but cannot approve it or add files. If they are deactivated, on leave, or are the one who is late, the administrators are told instead.
- **Only the right people:** whoever claimed the document, or the whole group if nobody did, or those who have not approved yet. Colleagues covering for someone on leave are included.
- **Each notice is sent once** per deadline, in the app and by email. A new stage has a new deadline.
- **Also fixed:** very long document or stage names no longer break starting or forwarding a document.
- **It needs a time limit:** stages without "SLA Target in Hours" send nothing.
- **Where:** `deadlineService.js`, `deadlineWorker.js` (checks every minute), `notificationService.js`, migration `029`.

### Before deploying
- Migration `029` runs automatically when the API container starts.
- Documents that are already overdue on that day send no notice, to avoid many emails at once. Check them under **All Instances → Overdue**.
- The new choice applies to documents started from then on. Documents already running tell the administrators.

---

## Build 3: Leave cover (2026-12-24)

### 12. Leave cover (out of office) ✅
- **Before:** when someone was on leave, their documents waited until they came back or an admin reassigned each one.
- **Now:** choose a colleague and the dates under **Profile → Leave**. Admins can do it for anyone on the new **Leave** page.
- **During the leave** the colleague gets the notifications, sees the work in My Tasks marked "Covering for …", and can claim, edit and decide. The person on leave can still act too.
- **The history is honest:** it shows "Chamari on behalf of Amal", never Amal alone.
- **It ends by itself** after the last day, or earlier with **End now**.
- **Safety rules:** nobody can approve their own document as someone's cover, or give two approvals where everyone must approve. Cover does not pass on to a third person. The colleague cannot open finished documents of the person on leave.
- **Who can be chosen:** people from your own groups. An admin can choose anyone.
- **If the colleague goes on leave too,** the system says who is left without cover.
- **Where:** `actingIdentityService.js`, `leaveCoverService.js`, `LeaveCover.tsx`, `LeavePage.tsx`, migration `028`.

### 13. Documents written in the system open with their text ✅
- **Before:** a document written in the system (not Word) usually opened as an empty page. Pressing **Save** then replaced its text with nothing. A page left open also kept showing the old text after someone else changed it.
- **Now:** the editor waits for the text, and shows a newer version when there is one. It never overwrites what you are typing.
- **Text already lost this way** can still be read in the older versions with **Compare Revisions**.
- **Where:** `RichTextEditor.tsx`, `DocumentPanel.tsx`, `InstanceDetailPage.tsx`.

### Before deploying
- Migration `028` runs automatically when the API container starts.

---

## Build 2: Online editing (2026-12-24)

### 7. A document cannot change after it is approved ✅
- **Before:** OnlyOffice sends its file up to about 25 seconds after the editor closes. That file was added even if the document had been approved, cancelled or sent back meanwhile. After approving, the editor also stayed open for typing.
- **Now:** Forward, Send Back, Reject, Release and Reassign first save what was typed online and wait for it (usually 1 to 2 seconds), so the approved document contains the last edits. "Upload new version" does the same.
- **If the edits cannot be saved,** the action is refused with a clear message instead of losing them.
- **Edits that arrive too late** (for example from an old tab) are never added. The audit log shows `late_edit_refused` and the person gets a notification. The refused text itself is not kept.
- **On the page:** the buttons wait while typing is still being sent, and the editor switches to view-only after the decision.
- **Behaviour to know:** if OnlyOffice is down while someone has a document open in the editor, that document cannot be approved until OnlyOffice is back (7 days at most since item 19).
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

| Issue | Effect | Where |
|---|---|---|
| The guide gives the database folder to user 999, but `postgres:16-alpine` uses 70 | The folder has the wrong owner on a new server | `deploy/DEPLOY.md`, line 27 |
| The guide says to switch on versioning in R2 | R2 does not offer it; a copy to a second bucket is needed | `deploy/DEPLOY.md`, line 63 |

## Planned next ⏳

**Mobile app ⏳ Planned, building not started.** One Flutter app for Android and iPhone. Decided on 2027-01-01: the first release runs on the DOK server. The app can also connect to other servers from its first version. A customer's own server is a paid option later.

| Phase | Work | Status |
|---|---|---|
| 0 | Put today's version on the live server, with a backup outside it | ⏳ |
| 1 | Safe long login, two-step login, company check in the database, PDF view, files and photos as answers in a form | ⏳ |
| 2 | App for approvers | ⏳ |
| 3 | App for everyone: send requests with photos, drafts, leave cover | ⏳ |
| 4 | Setup page for a new company, limits, logo, company login | ⏳ |
| 5 | Package for a customer's own server, only after a first order | ⏳ |

Other ideas, not agreed: approve from email, and an API with webhooks.
