const db = require('../config/db');
const AppError = require('../utils/AppError');
const { parseTimeZone } = require('../utils/validation');
const { formatTicket } = require('../utils/ticket');
const { formatAnswer } = require('../utils/answerText');
const { stageApplies } = require('../utils/stageConditions');
const { createPdf } = require('../utils/pdf');
const { translator, localeOf } = require('../i18n');
const { getInstanceDetail } = require('./workflowInstanceService');
const { findSignatures, identifyDocument } = require('./signatureService');

const INK = '#16223B';
const MUTED = '#5F6B7C';
const RULE = '#D5DCE5';
const GREEN = '#1F7A4D';
const AMBER = '#9A6200';
const MARGIN = 56;
const LABEL_WIDTH = 130;

const nameOf = (alias) => db.raw(`COALESCE(${alias}.full_name, ${alias}.email) as ${alias}_name`);

async function findApprovals(instance) {
  const rows = await db('instance_stage_approvals as approval')
    .join('users as approver', 'approver.id', 'approval.user_id')
    .leftJoin('users as actor', 'actor.id', 'approval.acted_by_id')
    .where({ 'approval.tenant_id': instance.tenant_id, workflow_instance_id: instance.id, decision: 'approved' })
    .orderBy('approval.created_at')
    .select('approval.stage_order', 'approval.comment', 'approval.created_at', 'approval.acted_by_id', 'approval.user_id')
    .select('approver.email as approver_email', 'actor.email as actor_email', nameOf('approver'), nameOf('actor'));
  return rows.map((row) => ({
    stageOrder: row.stage_order,
    userId: row.acted_by_id || row.user_id,
    name: row.actor_name || row.approver_name,
    email: row.actor_email || row.approver_email,
    onBehalfOfId: row.acted_by_id ? row.user_id : null,
    onBehalfOfName: row.acted_by_id ? row.approver_name : null,
    comment: row.comment,
    at: row.created_at,
  }));
}

// Documents from before each approval was kept still have their history.
async function findForwards(instance) {
  const rows = await db('stage_actions as action')
    .join('users as actor', 'actor.id', 'action.actor_id')
    .leftJoin('users as principal', 'principal.id', 'action.on_behalf_of_id')
    .where({ 'action.tenant_id': instance.tenant_id, workflow_instance_id: instance.id, action_type: 'forward' })
    .orderBy('action.created_at')
    .select('action.from_stage_order', 'action.comment', 'action.created_at', 'action.actor_id', 'action.on_behalf_of_id', 'actor.email')
    .select(nameOf('actor'), nameOf('principal'));
  return rows.map((row) => ({
    stageOrder: row.from_stage_order,
    userId: row.actor_id,
    name: row.actor_name,
    email: row.email,
    onBehalfOfId: row.on_behalf_of_id,
    onBehalfOfName: row.principal_name,
    comment: row.comment,
    at: row.created_at,
  }));
}

// Everything the certificate says about a request that has been approved.
async function describeCertificate(tenantId, instanceId) {
  const { instance, documentType } = await getInstanceDetail(tenantId, instanceId);
  if (instance.status !== 'completed') {
    throw new AppError(400, 'There is a certificate only once everything has been approved');
  }
  const [tenant, sender, stages, approvals, forwards, signatures, document] = await Promise.all([
    db('tenants').where({ id: tenantId }).first('name'),
    db('users').where({ tenant_id: tenantId, id: instance.created_by }).first('email', 'full_name'),
    db('workflow_stages').where({ tenant_id: tenantId, workflow_template_id: instance.workflow_template_id }).orderBy('stage_order'),
    findApprovals(instance),
    findForwards(instance),
    findSignatures(instance),
    identifyDocument(instance),
  ]);
  const valid = signatures.filter((signature) => signature.voided_at === null);

  return {
    instance,
    companyName: tenant.name,
    documentTypeName: documentType.name,
    senderName: sender.full_name || sender.email,
    senderEmail: sender.email,
    sentAt: instance.created_at,
    finishedAt: instance.finished_at,
    document,
    stages: stages.map((stage) => {
      const atStage = (list) => list.filter((entry) => entry.stageOrder === stage.stage_order);
      const applies = stageApplies(stage, instance);
      const recorded = atStage(approvals);
      const decisions = recorded.length > 0 ? recorded : atStage(forwards).slice(-1);
      return {
        name: stage.name,
        applies,
        approvals: !applies
          ? []
          : decisions.map((decision) => {
              const signature = valid.find(
                (entry) =>
                  entry.stage_order === stage.stage_order &&
                  entry.signer_id === decision.userId &&
                  entry.on_behalf_of_id === decision.onBehalfOfId,
              );
              return {
                ...decision,
                // As it was when they signed, whatever their profile says now.
                ...(signature && { name: signature.signer_name, email: signature.signer_email }),
                signature: signature
                  ? {
                      image: signature.image,
                      versionNumber: signature.version_number,
                      isUnchanged: signature.document_sha256 === (document?.sha256 ?? null),
                    }
                  : null,
              };
            }),
      };
    }),
  };
}

function drawCertificate(details, { t, language, timeZone }) {
  const { instance } = details;
  const ticket = formatTicket(instance);
  const { document: pdf, write, finish } = createPdf({
    margins: { top: MARGIN, bottom: 72, left: MARGIN, right: MARGIN },
    info: { Title: `${t('Approval certificate')} ${ticket}`, Author: details.companyName },
  });
  const width = pdf.page.width - 2 * MARGIN;
  const bottom = pdf.page.height - 72;
  const pageCount = () => pdf.bufferedPageRange().count;
  const moment = (value) => new Intl.DateTimeFormat(localeOf(language), { dateStyle: 'long', timeStyle: 'short', timeZone }).format(value);

  // Starts a new page when less than `height` is left on this one.
  const keepTogether = (height) => pdf.y + height > bottom && pdf.addPage();
  const line = (text, options, gap = 4) => {
    write(text, MARGIN + (options.indent ?? 0), pdf.y, { width: width - (options.indent ?? 0), ...options });
    pdf.y += gap;
  };
  const divider = () => {
    pdf.moveTo(MARGIN, pdf.y).lineTo(MARGIN + width, pdf.y).lineWidth(0.75).strokeColor(RULE).stroke();
    pdf.y += 12;
  };
  const heading = (text, room = 80) => {
    keepTogether(room);
    pdf.y += 12;
    line(text, { size: 13, weight: 'bold', color: INK }, 6);
    divider();
  };
  function fact(label, value) {
    keepTogether(30);
    const top = pdf.y;
    const page = pageCount();
    write(label, MARGIN, top, { width: LABEL_WIDTH - 12, color: MUTED });
    const labelEnd = pdf.y;
    const samePage = pageCount() === page;
    write(value, MARGIN + LABEL_WIDTH, samePage ? top : pdf.y, { width: width - LABEL_WIDTH, color: INK });
    if (samePage && pageCount() === page) pdf.y = Math.max(pdf.y, labelEnd);
    pdf.y += 6;
  }

  line(details.companyName, { size: 11, color: MUTED }, 6);
  line(t('Approval certificate'), { size: 22, weight: 'bold', color: INK }, 4);
  line(`${ticket} · ${details.documentTypeName}`, { size: 13, color: INK }, 8);
  line(t('Approved on {date}', { date: moment(details.finishedAt) }), { size: 11, weight: 'bold', color: GREEN }, 14);
  divider();
  fact(t('Sent by'), details.senderName === details.senderEmail ? details.senderEmail : `${details.senderName} (${details.senderEmail})`);
  fact(t('Sent on'), moment(details.sentAt));

  const answered = instance.form_fields.filter((field) => Object.hasOwn(instance.form_values, field.id));
  if (answered.length > 0) {
    heading(t('Request details'));
    for (const field of answered) fact(field.label, formatAnswer(field, instance.form_values[field.id], t, localeOf(language)));
  }

  heading(t('Approvals'), 210);
  details.stages.forEach((stage, index) => {
    // The name of a stage stays with its first approval.
    keepTogether(stage.approvals[0]?.signature ? 160 : 70);
    line(`${index + 1}. ${stage.name}`, { size: 11, weight: 'bold', color: INK });
    if (!stage.applies) line(t('Not needed for this request'), { indent: 16, color: MUTED }, 10);
    for (const approval of stage.approvals) {
      const { signature } = approval;
      keepTogether(signature ? 130 : 50);
      const person = approval.name === approval.email ? approval.email : `${approval.name} (${approval.email})`;
      line(approval.onBehalfOfName ? t('{person}, on behalf of {name}', { person, name: approval.onBehalfOfName }) : person, { indent: 16, color: INK }, 2);
      line(`${signature ? t('Approved and signed') : t('Approved')} · ${moment(approval.at)}`, { indent: 16, color: GREEN }, 3);
      if (approval.comment) line(`“${approval.comment}”`, { indent: 16 }, 3);
      if (signature) {
        keepTogether(62);
        pdf.image(signature.image, MARGIN + 16, pdf.y + 2, { fit: [150, 50] });
        pdf.y += 58;
        if (!signature.isUnchanged) {
          line(
            signature.versionNumber
              ? t('Signed version {number}. The document was changed after this signature.', { number: signature.versionNumber })
              : t('Signed the original document. It was changed after this signature.'),
            { indent: 16, color: AMBER },
            3,
          );
        }
      }
      pdf.y += 8;
    }
  });

  if (details.document) {
    heading(t('Approved document'));
    fact(t('Version'), details.document.versionNumber ? String(details.document.versionNumber) : t('Original'));
    fact(t('Fingerprint (SHA-256)'), details.document.sha256);
  }

  const { start, count } = pdf.bufferedPageRange();
  for (let page = start; page < start + count; page += 1) {
    pdf.switchToPage(page);
    // Below the margin, where text would otherwise start another page.
    pdf.page.margins.bottom = 0;
    const footer = [
      `${ticket} · ${t('Page {number} of {count}', { number: page - start + 1, count })}`,
      t('Made on {date}. Times are for {zone}.', { date: moment(new Date()), zone: timeZone }),
      t('Reference {id}', { id: instance.id }),
    ];
    footer.forEach((text, index) => write(text, MARGIN, pdf.page.height - 56 + index * 13, { width, size: 8, color: MUTED }));
  }
  return finish();
}

async function createCertificate(tenantId, instanceId, { language, timeZone: requested }) {
  const timeZone = parseTimeZone(requested);
  const details = await describeCertificate(tenantId, instanceId);
  return { fileName: `${formatTicket(details.instance)}.pdf`, file: await drawCertificate(details, { t: translator(language), language, timeZone }) };
}

module.exports = { describeCertificate, createCertificate };
