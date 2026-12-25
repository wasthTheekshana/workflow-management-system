const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { createTenant, createUser, createDocumentType, removeTenants } = require('./helpers/fixtures');

// Stages where several people decide: who they are can change while a document
// is waiting there.
describe('changing the approvers of a stage where several people decide', () => {
  let tenantId;
  let admin;
  let submitter;
  let amal;
  let bimal;
  let chamari;

  beforeAll(async () => {
    tenantId = await createTenant();
    admin = await createUser(tenantId, { isAdmin: true });
    submitter = await createUser(tenantId);
  });

  beforeEach(async () => {
    [amal, bimal, chamari] = [await createUser(tenantId), await createUser(tenantId), await createUser(tenantId)];
  });

  afterAll(async () => {
    await removeTenants(tenantId);
    await db.destroy();
  });

  const send = (method, url, user, body) => request(app)[method](url).set(user.auth).send(body);
  const open = async (id, user) => (await send('get', `/instances/${id}`, user)).body;
  const approve = (id, user) => send('post', `/instances/${id}/forward`, user, {});
  const reassign = (id, body) => send('post', `/admin/instances/${id}/reassign`, admin, body);
  const assignedTo = async (user) => (await send('get', '/instances/my-tasks', user)).body.assignedToMe.map((task) => task.id);

  // A document waiting for Amal and Bimal, with a second stage after it.
  async function start(consensusType, kind = 'group') {
    const [team] = await db(`${kind}s`).insert({ tenant_id: tenantId, name: `Team ${amal.id}` }).returning('*');
    await db(`user_${kind}s`).insert(
      [amal, bimal].map((user) => ({ tenant_id: tenantId, user_id: user.id, [`${kind}_id`]: team.id })),
    );
    const { documentTypeId } = await createDocumentType(tenantId, admin.id, {
      stages: [
        { assignee_type: kind, [`assignee_${kind}_id`]: team.id, consensus_type: consensusType },
        { assignee_type: 'user', assignee_user_id: admin.id },
      ],
    });
    const { body } = await send('post', '/instances', submitter, { documentTypeId });
    return { id: body.id, members: `/admin/${kind}s/${team.id}/members` };
  }

  describe('reassigning', () => {
    it('gives one person\'s approval to somebody else', async () => {
      const { id } = await start('all');
      await approve(id, amal).expect(200);

      await reassign(id, { userId: chamari.id, fromUserId: bimal.id }).expect(200);

      expect((await approve(id, bimal)).status).toBe(403);
      expect(await assignedTo(bimal)).not.toContain(id);
      expect(await assignedTo(chamari)).toContain(id);
      expect((await open(id, chamari)).stageApprovals).toMatchObject({ approvedCount: 1, totalRequired: 2 });
      const { body } = await approve(id, chamari).expect(200);
      expect(body.current_stage_order).toBe(2);
    });

    it('works where any one of them can approve', async () => {
      const { id } = await start('any');
      await reassign(id, { userId: chamari.id, fromUserId: bimal.id }).expect(200);
      expect((await approve(id, bimal)).status).toBe(403);
      expect((await approve(id, chamari)).body.current_stage_order).toBe(2);
    });

    it('adds an approver when nobody is replaced', async () => {
      const { id } = await start('all');
      await reassign(id, { userId: chamari.id }).expect(200);
      expect((await open(id, admin)).stageApprovals.totalRequired).toBe(3);
      expect((await open(id, chamari)).canDecide).toBe(true);
    });

    it('tells the new approver', async () => {
      const { id } = await start('all');
      await reassign(id, { userId: chamari.id, fromUserId: bimal.id });
      const notices = await db('notifications').where({ workflow_instance_id: id, recipient_user_id: chamari.id });
      expect(notices).toHaveLength(1);
    });

    it('moves the document on when only people who approved are left', async () => {
      const { id } = await start('all');
      await approve(id, amal);
      const { body } = await reassign(id, { userId: amal.id, fromUserId: bimal.id }).expect(200);
      expect(body.current_stage_order).toBe(2);
    });

    it('refuses to replace somebody who has approved, or who is not an approver', async () => {
      const { id } = await start('all');
      await approve(id, amal);
      expect((await reassign(id, { userId: chamari.id, fromUserId: amal.id })).status).toBe(400);
      expect((await reassign(id, { userId: bimal.id, fromUserId: chamari.id })).status).toBe(400);
      expect((await reassign(id, { userId: bimal.id })).status).toBe(400);
    });

    it('lasts only while the document is at that stage', async () => {
      const { id } = await start('all');
      await reassign(id, { userId: chamari.id, fromUserId: bimal.id });
      await approve(id, amal);
      await approve(id, chamari);
      await send('post', `/instances/${id}/send-back`, admin, {}).expect(200);

      const approvers = (await open(id, admin)).stageApprovals.eligibleApprovers.map((approver) => approver.id);
      expect(approvers.sort()).toEqual([amal.id, bimal.id].sort());
    });

    it('still replaces the only holder of an ordinary stage', async () => {
      const { id } = await start('single');
      await reassign(id, { userId: chamari.id }).expect(200);
      expect((await approve(id, chamari)).status).toBe(200);
    });

    it('lets go of an approver who is deactivated after being added', async () => {
      const { id } = await start('all');
      await reassign(id, { userId: chamari.id });
      await approve(id, amal);
      await approve(id, bimal);
      await send('patch', `/admin/users/${chamari.id}`, admin, { isActive: false }).expect(200);
      expect((await open(id, admin)).current_stage_order).toBe(2);
    });
  });

  describe('leaving the team', () => {
    it.each(['group', 'role'])('moves the document on when the last person to approve leaves the %s', async (kind) => {
      const { id, members } = await start('all', kind);
      await approve(id, amal);
      await send('delete', `${members}/${bimal.id}`, admin).expect(204);
      expect((await open(id, admin)).current_stage_order).toBe(2);
    });

    it('keeps waiting while somebody else still has to approve', async () => {
      const { id, members } = await start('all');
      await send('delete', `${members}/${bimal.id}`, admin).expect(204);
      expect((await open(id, admin)).current_stage_order).toBe(1);
    });
  });

  describe('what a person can do', () => {
    it('does not offer an administrator an approval they may not give', async () => {
      const { id } = await start('all');
      expect(await open(id, admin)).toMatchObject({ canDecide: false, canEdit: false, canClaim: false });
      expect(await open(id, amal)).toMatchObject({ canDecide: true, canEdit: false, canClaim: false });
      await approve(id, amal);
      expect((await open(id, amal)).canDecide).toBe(false);
    });

    it('offers claiming only to those who can claim, and deciding to who has claimed', async () => {
      const { id } = await start('single');
      expect(await open(id, admin)).toMatchObject({ canDecide: false, canClaim: false });
      expect(await open(id, amal)).toMatchObject({ canDecide: false, canClaim: true });
      await send('post', `/instances/${id}/claim`, amal).expect(200);
      expect(await open(id, amal)).toMatchObject({ canDecide: true, canEdit: true, canClaim: false });
      expect((await open(id, bimal)).canClaim).toBe(false);
    });
  });
});
