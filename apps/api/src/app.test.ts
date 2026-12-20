import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createAppServer } from './app.js';
import { createDatabase } from './db.js';

async function setupTestServer() {
  const db = await createDatabase({ inMemory: true });
  const { server } = createAppServer(db);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function login(email: string, password: string): Promise<string> {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as { token: string };
    return data.token;
  }

  return {
    baseUrl,
    login,
    async teardown() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await db.close();
    },
  };
}

test('full clinic queue flow: emit, call, recall limit, absent, reactivate, finish, and RBAC', async () => {
  const ctx = await setupTestServer();
  try {
    const recepToken = await ctx.login('recepcao@vidaativa.com', 'recepcao123');
    const fisioToken = await ctx.login('rafael@vidaativa.com', 'fisio123');
    const adminToken = await ctx.login('admin@vidaativa.com', 'admin123');

    // RBAC check: recepcao cannot view admin reports
    const forbiddenReport = await fetch(`${ctx.baseUrl}/api/reports/summary`, {
      headers: { Authorization: `Bearer ${recepToken}` },
    });
    assert.equal(forbiddenReport.status, 403);

    // Emit a normal ticket from reception
    const createRes = await fetch(`${ctx.baseUrl}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${recepToken}` },
      body: JSON.stringify({
        patientName: 'Carlos Eduardo',
        priorityType: 'NORMAL',
      }),
    });
    assert.equal(createRes.status, 201);

    // Physio calls next (seed has P-001 PRIORITARIO waiting, so P-001 should be called first)
    const callRes = await fetch(`${ctx.baseUrl}/api/tickets/call-next`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fisioToken}` },
      body: JSON.stringify({ roomId: 'room-1' }),
    });
    assert.equal(callRes.status, 200);
    const calledData = (await callRes.json()) as { ticket: { id: string; code: string; callCount: number } };
    assert.equal(calledData.ticket.code, 'P-001');
    assert.equal(calledData.ticket.callCount, 1);

    // Recall 1 & Recall 2 allowed (maxRecalls = 2 => 3 total calls)
    const r1 = await fetch(`${ctx.baseUrl}/api/tickets/${calledData.ticket.id}/recall`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fisioToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(r1.status, 200);

    const r2 = await fetch(`${ctx.baseUrl}/api/tickets/${calledData.ticket.id}/recall`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fisioToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(r2.status, 200);

    // 3rd recall must be rejected
    const r3 = await fetch(`${ctx.baseUrl}/api/tickets/${calledData.ticket.id}/recall`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fisioToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(r3.status, 409);

    // Mark absent
    const absRes = await fetch(`${ctx.baseUrl}/api/tickets/${calledData.ticket.id}/absent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fisioToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(absRes.status, 200);

    // Reception reactivates absent ticket
    const reactRes = await fetch(`${ctx.baseUrl}/api/tickets/${calledData.ticket.id}/reactivate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${recepToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(reactRes.status, 200);
    const reactData = (await reactRes.json()) as { ticket: { status: string; callCount: number } };
    assert.equal(reactData.ticket.status, 'AGUARDANDO');
    assert.equal(reactData.ticket.callCount, 0);

    // Admin report summary succeeds
    const reportRes = await fetch(`${ctx.baseUrl}/api/reports/summary`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(reportRes.status, 200);
  } finally {
    await ctx.teardown();
  }
});

test('offline sync batch handles idempotency and concurrent call conflicts', async () => {
  const ctx = await setupTestServer();
  try {
    const recepToken = await ctx.login('recepcao@vidaativa.com', 'recepcao123');
    const fisio1Token = await ctx.login('rafael@vidaativa.com', 'fisio123');
    const fisio2Token = await ctx.login('camila@vidaativa.com', 'fisio123');

    const offlineTicketId = 'tkt-offline-1';
    const mutCreate = {
      clientMutationId: 'mut-create-1',
      action: 'TICKET_CREATE',
      entityId: offlineTicketId,
      baseVersion: null,
      payload: {
        code: 'N-OFF-001',
        patientName: 'Paciente Offline',
        priorityType: 'NORMAL',
      },
      clientTimestamp: new Date().toISOString(),
    };

    // Sync creation twice -> first APPLIED, second DUPLICATE_IGNORED
    const s1 = await fetch(`${ctx.baseUrl}/api/sync/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${recepToken}` },
      body: JSON.stringify({ mutations: [mutCreate, mutCreate] }),
    });
    assert.equal(s1.status, 200);
    const s1Data = (await s1.json()) as { results: Array<{ status: string }> };
    assert.equal(s1Data.results[0].status, 'APPLIED');
    assert.equal(s1Data.results[1].status, 'DUPLICATE_IGNORED');

    // Physio 1 calls offlineTicketId offline -> APPLIED
    const s2 = await fetch(`${ctx.baseUrl}/api/sync/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fisio1Token}` },
      body: JSON.stringify({
        mutations: [
          {
            clientMutationId: 'mut-call-p1',
            action: 'TICKET_CALL',
            entityId: offlineTicketId,
            baseVersion: 1,
            payload: { physioId: 'usr-fisio-1', roomId: 'room-1' },
            clientTimestamp: new Date().toISOString(),
          },
        ],
      }),
    });
    assert.equal(s2.status, 200);
    const s2Data = (await s2.json()) as { results: Array<{ status: string }> };
    assert.equal(s2Data.results[0].status, 'APPLIED');

    // Physio 2 also tried calling the exact same ticket while offline -> CONFLICT_RESOLVED
    const s3 = await fetch(`${ctx.baseUrl}/api/sync/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fisio2Token}` },
      body: JSON.stringify({
        mutations: [
          {
            clientMutationId: 'mut-call-p2',
            action: 'TICKET_CALL',
            entityId: offlineTicketId,
            baseVersion: 1,
            payload: { physioId: 'usr-fisio-2', roomId: 'room-2' },
            clientTimestamp: new Date().toISOString(),
          },
        ],
      }),
    });
    assert.equal(s3.status, 200);
    const s3Data = (await s3.json()) as { results: Array<{ status: string; ticket?: { status: string } }> };
    assert.equal(s3Data.results[0].status, 'CONFLICT_RESOLVED');
    assert.equal(s3Data.results[0].ticket?.status, 'CHAMANDO');
  } finally {
    await ctx.teardown();
  }
});

test('supports patient update, ticket listing, admin settings read, and health db check', async () => {
  const ctx = await setupTestServer();
  try {
    const adminToken = await ctx.login('admin@vidaativa.com', 'admin123');
    const recepToken = await ctx.login('recepcao@vidaativa.com', 'recepcao123');

    const healthRes = await fetch(`${ctx.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { ok: boolean; dbConnected: boolean };
    assert.equal(health.ok, true);
    assert.equal(health.dbConnected, true);

    const patchPat = await fetch(`${ctx.baseUrl}/api/patients/pat-1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${recepToken}` },
      body: JSON.stringify({ phone: '(11) 90000-1111' }),
    });
    assert.equal(patchPat.status, 200);
    const patData = (await patchPat.json()) as { patient: { phone: string | null } };
    assert.equal(patData.patient.phone, '(11) 90000-1111');

    const ticketsRes = await fetch(`${ctx.baseUrl}/api/tickets?status=AGUARDANDO`, {
      headers: { Authorization: `Bearer ${recepToken}` },
    });
    assert.equal(ticketsRes.status, 200);
    const ticketsData = (await ticketsRes.json()) as { tickets: Array<{ status: string }> };
    assert.ok(ticketsData.tickets.length >= 1);
    assert.ok(ticketsData.tickets.every((t) => t.status === 'AGUARDANDO'));

    const settingsRes = await fetch(`${ctx.baseUrl}/api/admin/settings`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(settingsRes.status, 200);
    const settingsData = (await settingsRes.json()) as { settings: { clinicName: string } };
    assert.equal(settingsData.settings.clinicName, 'Clínica Vida Ativa');
  } finally {
    await ctx.teardown();
  }
});
