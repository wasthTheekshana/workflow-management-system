const crypto = require('crypto');
const JSZip = require('jszip');
const db = require('../../src/config/db');
const { signToken } = require('../../src/utils/jwt');

// Tables in child-to-parent order, so a tenant can be removed without
// tripping the composite foreign keys that have no ON DELETE CASCADE.
const TENANT_TABLES = [
  'notifications',
  'comments',
  'instance_attachments',
  'instance_stage_approvals',
  'stage_actions',
  'instance_versions',
  'workflow_instances',
  'document_types',
  'workflow_stages',
  'workflow_templates',
  'template_file_versions',
  'template_files',
  'user_groups',
  'groups',
  'user_roles',
  'roles',
  'users',
];

async function createTenant() {
  const [tenant] = await db('tenants').insert({ name: `Tenant ${crypto.randomUUID()}` }).returning('*');
  return tenant.id;
}

async function createUser(tenantId, { isAdmin = false } = {}) {
  const [user] = await db('users')
    .insert({
      tenant_id: tenantId,
      email: `${crypto.randomUUID()}@example.com`,
      password_hash: 'x',
      is_admin: isAdmin,
    })
    .returning('*');
  const token = signToken({ sub: user.id, tenant_id: tenantId, is_admin: isAdmin });
  return { id: user.id, email: user.email, auth: { Authorization: `Bearer ${token}` } };
}

// `stages` rows use workflow_stages column names; order is the array order.
async function createDocumentType(tenantId, uploaderId, { stages, contentFormat = 'richtext', templatePayload }) {
  const [templateFile] = await db('template_files')
    .insert({ tenant_id: tenantId, name: 'Template', content_format: contentFormat })
    .returning('*');
  const payload =
    templatePayload || (contentFormat === 'richtext' ? { content: JSON.stringify(richText('Original text')) } : { file_path: 'x/y.docx' });
  await db('template_file_versions').insert({
    tenant_id: tenantId,
    template_file_id: templateFile.id,
    version_number: 1,
    uploaded_by: uploaderId,
    ...payload,
  });
  const [workflowTemplate] = await db('workflow_templates').insert({ tenant_id: tenantId, name: 'Flow' }).returning('*');
  await db('workflow_stages').insert(
    stages.map((stage, index) => ({
      tenant_id: tenantId,
      workflow_template_id: workflowTemplate.id,
      stage_order: index + 1,
      name: `Stage ${index + 1}`,
      ...stage,
    })),
  );
  const [documentType] = await db('document_types')
    .insert({
      tenant_id: tenantId,
      name: 'Doc',
      template_file_id: templateFile.id,
      workflow_template_id: workflowTemplate.id,
    })
    .returning('*');
  return { documentTypeId: documentType.id, workflowTemplateId: workflowTemplate.id };
}

function richText(...paragraphs) {
  return {
    type: 'doc',
    content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
  };
}

// A real (minimal) .docx: a zip whose word/document.xml holds the paragraphs.
async function docxBuffer(...paragraphs) {
  const zip = new JSZip();
  const body = paragraphs.map((text) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`).join('');
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
  );
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

async function removeTenants(...tenantIds) {
  for (const table of TENANT_TABLES) {
    await db(table).whereIn('tenant_id', tenantIds).del();
  }
  await db('tenants').whereIn('id', tenantIds).del();
}

module.exports = { createTenant, createUser, createDocumentType, richText, docxBuffer, removeTenants };
