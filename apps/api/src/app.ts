import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import type { OutboxMutation, QueueSnapshot, Ticket, WsMessage } from '@vida-ativa/shared';
import type { Database } from './db.js';
import {
  QueueRuleError,
  applyMutationBatch,
  buildReportsSummary,
  callTicket,
  createTicket,
  getSettings,
  getSnapshot,
  mapEventRow,
  mapPatientRow,
  mapRoomRow,
  mapTicketRow,
  mapUserRow,
  recallTicket,
  reorderWaitingTicket,
  transitionTicketStatus,
  type ActorInfo,
} from './queueService.js';
import { hashPassword, requireAuth, requireRole, signAuthToken, verifyPassword } from './security.js';

function actorFromReq(req: Request): ActorInfo {
  if (!req.auth) throw new Error('Usuário não autenticado');
  return {
    userId: req.auth.sub,
    name: req.auth.name,
    role: req.auth.role,
  };
}

export function createAppServer(db: Database) {
  const app = express();
  const corsOrigin = process.env.CORS_ORIGIN;
  app.use(
    cors({
      origin: corsOrigin ? corsOrigin.split(',').map((s) => s.trim()) : true,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));

  const server = http.createServer(app);
  const wss = process.env.VERCEL ? null : new WebSocketServer({ server, path: '/ws' });

  function broadcast(msg: WsMessage): void {
    if (!wss) return;
    const data = JSON.stringify(msg);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(data);
      }
    }
  }

  async function broadcastSnapshot(calledEvent?: { ticket: Ticket; isRecall: boolean }): Promise<QueueSnapshot> {
    const snapshot = await getSnapshot(db);
    if (calledEvent) {
      broadcast({ type: 'ticket:called', payload: calledEvent });
    }
    broadcast({ type: 'queue:updated', payload: snapshot });
    return snapshot;
  }

  wss?.on('connection', async (ws) => {
    try {
      const snapshot = await getSnapshot(db);
      ws.send(JSON.stringify({ type: 'snapshot', payload: snapshot } satisfies WsMessage));
    } catch {
      // Ignore initial send error on closed socket
    }

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(String(raw)) as { type?: string };
        if (parsed.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', payload: { serverTime: new Date().toISOString() } } satisfies WsMessage));
        }
      } catch {
        // Ignore malformed messages
      }
    });
  });

  // Healthcheck
  app.get('/api/health', async (_req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({
        ok: true,
        dialect: db.dialect,
        dbConnected: true,
        serverTime: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        dialect: db.dialect,
        dbConnected: false,
        error: err instanceof Error ? err.message : 'Database connection error',
      });
    }
  });

  // Auth
  const loginSchema = z.object({
    email: z.string().email(),
    password: z.string().min(1),
  });

  app.post('/api/auth/login', async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'E-mail e senha são obrigatórios.' });
      return;
    }

    const userRes = await db.query('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [parsed.data.email]);
    const row = userRes.rows[0];
    if (!row || !row.active || !verifyPassword(parsed.data.password, String(row.password_hash))) {
      res.status(401).json({ error: 'Credenciais inválidas ou usuário inativo.' });
      return;
    }

    const user = mapUserRow(row);
    const token = signAuthToken({
      sub: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    });

    res.json({ token, user });
  });

  app.get('/api/auth/me', requireAuth, async (req, res) => {
    const userRes = await db.query('SELECT * FROM users WHERE id = $1', [req.auth!.sub]);
    if (!userRes.rows[0]) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }
    res.json({ user: mapUserRow(userRes.rows[0]) });
  });

  // Public read-only TV snapshot for waiting-room display
  app.get('/api/tv/snapshot', async (_req, res) => {
    const snapshot = await getSnapshot(db);
    res.json(snapshot);
  });

  // Authenticated snapshot
  app.get('/api/queue/snapshot', requireAuth, async (_req, res) => {
    const snapshot = await getSnapshot(db);
    res.json(snapshot);
  });

  // Patients
  app.get('/api/patients', requireAuth, requireRole('ADMIN', 'RECEPCAO', 'FISIOTERAPEUTA'), async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      const list = await db.query('SELECT * FROM patients ORDER BY updated_at DESC LIMIT 50');
      res.json({ patients: list.rows.map(mapPatientRow) });
      return;
    }
    const like = `%${q}%`;
    const list = await db.query(
      `SELECT * FROM patients
       WHERE name ILIKE $1 OR COALESCE(cpf, '') ILIKE $1 OR COALESCE(phone, '') ILIKE $1
       ORDER BY name ASC LIMIT 30`,
      [like]
    );
    res.json({ patients: list.rows.map(mapPatientRow) });
  });

  const patientSchema = z.object({
    id: z.string().optional(),
    name: z.string().min(2),
    cpf: z.string().nullable().optional(),
    phone: z.string().nullable().optional(),
    birthDate: z.string().nullable().optional(),
    defaultPriority: z.enum(['PRIORITARIO', 'AGENDADO', 'NORMAL']).default('NORMAL'),
    defaultPriorityReason: z
      .enum(['IDOSO', 'GESTANTE', 'PCD', 'LACTANTE', 'CRIANCA_COLO', 'AGENDADO', 'OUTRO'])
      .nullable()
      .optional(),
    notes: z.string().nullable().optional(),
  });

  app.post('/api/patients', requireAuth, requireRole('ADMIN', 'RECEPCAO'), async (req, res) => {
    const parsed = patientSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos para paciente.', details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const id = d.id || crypto.randomUUID();
    const now = new Date().toISOString();
    await db.query(
      `INSERT INTO patients (id, name, cpf, phone, birth_date, default_priority, default_priority_reason, notes, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         cpf = EXCLUDED.cpf,
         phone = EXCLUDED.phone,
         birth_date = EXCLUDED.birth_date,
         default_priority = EXCLUDED.default_priority,
         default_priority_reason = EXCLUDED.default_priority_reason,
         notes = EXCLUDED.notes,
         updated_at = EXCLUDED.updated_at`,
      [
        id,
        d.name.trim(),
        d.cpf ?? null,
        d.phone ?? null,
        d.birthDate ?? null,
        d.defaultPriority,
        d.defaultPriorityReason ?? null,
        d.notes ?? null,
        now,
      ]
    );
    const saved = await db.query('SELECT * FROM patients WHERE id = $1', [id]);
    res.status(201).json({ patient: mapPatientRow(saved.rows[0]) });
  });

  app.patch('/api/patients/:id', requireAuth, requireRole('ADMIN', 'RECEPCAO'), async (req, res) => {
    const parsed = patientSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos para atualização de paciente.', details: parsed.error.flatten() });
      return;
    }
    const existing = await db.query('SELECT * FROM patients WHERE id = $1', [String(req.params.id)]);
    if (!existing.rows[0]) {
      res.status(404).json({ error: 'Paciente não encontrado.' });
      return;
    }
    const cur = existing.rows[0];
    const d = parsed.data;
    const now = new Date().toISOString();
    await db.query(
      `UPDATE patients
       SET name = $2,
           cpf = $3,
           phone = $4,
           birth_date = $5,
           default_priority = $6,
           default_priority_reason = $7,
           notes = $8,
           updated_at = $9
       WHERE id = $1`,
      [
        String(req.params.id),
        d.name ? d.name.trim() : cur.name,
        d.cpf !== undefined ? d.cpf : cur.cpf,
        d.phone !== undefined ? d.phone : cur.phone,
        d.birthDate !== undefined ? d.birthDate : cur.birth_date,
        d.defaultPriority ?? cur.default_priority,
        d.defaultPriorityReason !== undefined ? d.defaultPriorityReason : cur.default_priority_reason,
        d.notes !== undefined ? d.notes : cur.notes,
        now,
      ]
    );
    const updated = await db.query('SELECT * FROM patients WHERE id = $1', [String(req.params.id)]);
    res.json({ patient: mapPatientRow(updated.rows[0]) });
  });

  // Tickets
  app.get('/api/tickets', requireAuth, async (req, res) => {
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : null;
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    const params: unknown[] = [];
    let whereClause = '';
    if (status) {
      params.push(status);
      whereClause = 'WHERE t.status = $1';
    }
    params.push(limit);
    const ticketsRes = await db.query(
      `SELECT t.*,
         ap.name AS assigned_physio_name,
         cp.name AS called_by_physio_name,
         r.name AS room_name
       FROM tickets t
       LEFT JOIN users ap ON ap.id = t.assigned_physio_id
       LEFT JOIN users cp ON cp.id = t.called_by_physio_id
       LEFT JOIN rooms r ON r.id = t.room_id
       ${whereClause}
       ORDER BY t.created_at DESC
       LIMIT $${params.length}`,
      params
    );
    res.json({ tickets: ticketsRes.rows.map(mapTicketRow) });
  });
  const createTicketSchema = z.object({
    id: z.string().optional(),
    patientId: z.string().nullable().optional(),
    patientName: z.string().min(2),
    priorityType: z.enum(['PRIORITARIO', 'AGENDADO', 'NORMAL']).default('NORMAL'),
    priorityReason: z
      .enum(['IDOSO', 'GESTANTE', 'PCD', 'LACTANTE', 'CRIANCA_COLO', 'AGENDADO', 'OUTRO'])
      .nullable()
      .optional(),
    scheduledTime: z.string().nullable().optional(),
    assignedPhysioId: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
  });

  app.post('/api/tickets', requireAuth, requireRole('ADMIN', 'RECEPCAO'), async (req, res) => {
    const parsed = createTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos para emissão de senha.', details: parsed.error.flatten() });
      return;
    }
    const ticket = await createTicket(db, actorFromReq(req), parsed.data);
    const snapshot = await broadcastSnapshot();
    res.status(201).json({ ticket, snapshot });
  });

  const callNextSchema = z.object({
    roomId: z.string().min(1),
    physioId: z.string().optional(),
    ticketId: z.string().optional(),
  });

  app.post('/api/tickets/call-next', requireAuth, requireRole('ADMIN', 'FISIOTERAPEUTA'), async (req, res) => {
    const parsed = callNextSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Sala é obrigatória para chamar paciente.' });
      return;
    }
    const actor = actorFromReq(req);
    const physioId = req.auth!.role === 'ADMIN' && parsed.data.physioId ? parsed.data.physioId : actor.userId;
    const ticket = await callTicket(db, actor, {
      physioId,
      roomId: parsed.data.roomId,
      ticketId: parsed.data.ticketId,
    });
    const snapshot = await broadcastSnapshot({ ticket, isRecall: false });
    res.json({ ticket, snapshot });
  });

  app.post('/api/tickets/:id/recall', requireAuth, requireRole('ADMIN', 'FISIOTERAPEUTA'), async (req, res) => {
    const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId : undefined;
    const ticket = await recallTicket(db, actorFromReq(req), { ticketId: String(req.params.id), roomId });
    const snapshot = await broadcastSnapshot({ ticket, isRecall: true });
    res.json({ ticket, snapshot });
  });

  app.post('/api/tickets/:id/start', requireAuth, requireRole('ADMIN', 'FISIOTERAPEUTA'), async (req, res) => {
    const ticket = await transitionTicketStatus(db, actorFromReq(req), {
      ticketId: String(req.params.id),
      targetStatus: 'EM_ATENDIMENTO',
    });
    const snapshot = await broadcastSnapshot();
    res.json({ ticket, snapshot });
  });

  app.post('/api/tickets/:id/finish', requireAuth, requireRole('ADMIN', 'FISIOTERAPEUTA'), async (req, res) => {
    const ticket = await transitionTicketStatus(db, actorFromReq(req), {
      ticketId: String(req.params.id),
      targetStatus: 'FINALIZADO',
    });
    const snapshot = await broadcastSnapshot();
    res.json({ ticket, snapshot });
  });

  app.post('/api/tickets/:id/absent', requireAuth, requireRole('ADMIN', 'FISIOTERAPEUTA', 'RECEPCAO'), async (req, res) => {
    const details = typeof req.body?.details === 'string' ? req.body.details : 'Paciente ausente ao chamado';
    const ticket = await transitionTicketStatus(db, actorFromReq(req), {
      ticketId: String(req.params.id),
      targetStatus: 'AUSENTE',
      details,
    });
    const snapshot = await broadcastSnapshot();
    res.json({ ticket, snapshot });
  });

  app.post('/api/tickets/:id/reactivate', requireAuth, requireRole('ADMIN', 'RECEPCAO'), async (req, res) => {
    const ticket = await transitionTicketStatus(db, actorFromReq(req), {
      ticketId: String(req.params.id),
      targetStatus: 'AGUARDANDO',
      details: 'Reativado na fila pela recepção',
    });
    const snapshot = await broadcastSnapshot();
    res.json({ ticket, snapshot });
  });

  app.post('/api/tickets/:id/cancel', requireAuth, requireRole('ADMIN', 'RECEPCAO'), async (req, res) => {
    const ticket = await transitionTicketStatus(db, actorFromReq(req), {
      ticketId: String(req.params.id),
      targetStatus: 'CANCELADO',
      details: 'Cancelado pela recepção',
    });
    const snapshot = await broadcastSnapshot();
    res.json({ ticket, snapshot });
  });

  app.post('/api/tickets/:id/reorder', requireAuth, requireRole('ADMIN', 'RECEPCAO'), async (req, res) => {
    const directionSchema = z.object({ direction: z.enum(['UP', 'DOWN', 'TOP', 'CLEAR']) });
    const parsed = directionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Direção de reordenação inválida.' });
      return;
    }
    const ticket = await reorderWaitingTicket(db, actorFromReq(req), {
      ticketId: String(req.params.id),
      direction: parsed.data.direction,
    });
    const snapshot = await broadcastSnapshot();
    res.json({ ticket, snapshot });
  });

  // Offline-first batch sync endpoint
  const syncBatchSchema = z.object({
    mutations: z.array(
      z.object({
        clientMutationId: z.string().min(1),
        action: z.enum([
          'TICKET_CREATE',
          'TICKET_CALL',
          'TICKET_RECALL',
          'TICKET_START',
          'TICKET_FINISH',
          'TICKET_ABSENT',
          'TICKET_REACTIVATE',
          'TICKET_REORDER',
          'TICKET_CANCEL',
          'PATIENT_CREATE',
        ]),
        entityId: z.string(),
        baseVersion: z.number().nullable(),
        payload: z.record(z.unknown()),
        clientTimestamp: z.string(),
      })
    ),
  });

  app.post('/api/sync/batch', requireAuth, requireRole('ADMIN', 'RECEPCAO', 'FISIOTERAPEUTA'), async (req, res) => {
    const parsed = syncBatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Formato de lote de sincronização inválido.' });
      return;
    }

    const results = await applyMutationBatch(db, actorFromReq(req), parsed.data.mutations as OutboxMutation[]);
    const lastCallResult = [...results]
      .reverse()
      .find((r) => r.status === 'APPLIED' && r.ticket && r.ticket.status === 'CHAMANDO');
    const snapshot = await broadcastSnapshot(
      lastCallResult?.ticket
        ? { ticket: lastCallResult.ticket, isRecall: lastCallResult.ticket.callCount > 1 }
        : undefined
    );

    res.json({ results, snapshot });
  });

  // Reports
  app.get('/api/reports/summary', requireAuth, requireRole('ADMIN'), async (req, res) => {
    const now = new Date();
    const defaultFrom = new Date(now);
    defaultFrom.setHours(0, 0, 0, 0);
    const fromIso = typeof req.query.from === 'string' && req.query.from ? req.query.from : defaultFrom.toISOString();
    const toIso = typeof req.query.to === 'string' && req.query.to ? req.query.to : now.toISOString();
    const summary = await buildReportsSummary(db, fromIso, toIso);
    res.json(summary);
  });

  app.get('/api/reports/export.csv', requireAuth, requireRole('ADMIN'), async (req, res) => {
    const now = new Date();
    const defaultFrom = new Date(now);
    defaultFrom.setHours(0, 0, 0, 0);
    const fromIso = typeof req.query.from === 'string' && req.query.from ? req.query.from : defaultFrom.toISOString();
    const toIso = typeof req.query.to === 'string' && req.query.to ? req.query.to : now.toISOString();

    const ticketsRes = await db.query(
      `SELECT t.*, r.name AS room_name, cp.name AS physio_name
       FROM tickets t
       LEFT JOIN rooms r ON r.id = t.room_id
       LEFT JOIN users cp ON cp.id = t.called_by_physio_id
       WHERE t.created_at >= $1 AND t.created_at <= $2
       ORDER BY t.created_at ASC`,
      [fromIso, toIso]
    );

    const escapeCsv = (v: unknown) => `"${String(v ?? '').replaceAll('"', '""')}"`;
    const header = ['Senha', 'Paciente', 'Prioridade', 'Status', 'Sala', 'Fisioterapeuta', 'Chamadas', 'CriadoEm', 'ChamadoEm', 'IniciadoEm', 'FinalizadoEm'];
    const lines = [header.join(';')];
    for (const r of ticketsRes.rows) {
      lines.push(
        [
          r.code,
          r.patient_name,
          r.priority_type,
          r.status,
          r.room_name ?? '',
          r.physio_name ?? '',
          r.call_count,
          r.created_at,
          r.called_at ?? '',
          r.started_at ?? '',
          r.finished_at ?? '',
        ]
          .map(escapeCsv)
          .join(';')
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="relatorio-vida-ativa.csv"');
    res.send('\uFEFF' + lines.join('\n'));
  });

  // Admin: Users, Rooms, Settings, Audit Events, Backup
  app.get('/api/admin/users', requireAuth, requireRole('ADMIN'), async (_req, res) => {
    const usersRes = await db.query('SELECT * FROM users ORDER BY created_at ASC');
    res.json({ users: usersRes.rows.map(mapUserRow) });
  });

  app.post('/api/admin/users', requireAuth, requireRole('ADMIN'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(2),
      email: z.string().email(),
      password: z.string().min(4),
      role: z.enum(['ADMIN', 'RECEPCAO', 'FISIOTERAPEUTA', 'TV']),
      specialty: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados de usuário inválidos.' });
      return;
    }
    const id = crypto.randomUUID();
    const d = parsed.data;
    await db.query(
      `INSERT INTO users (id, name, email, password_hash, role, specialty, active)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
      [id, d.name.trim(), d.email.trim().toLowerCase(), hashPassword(d.password), d.role, d.specialty ?? null]
    );
    const created = await db.query('SELECT * FROM users WHERE id = $1', [id]);
    await broadcastSnapshot();
    res.status(201).json({ user: mapUserRow(created.rows[0]) });
  });

  app.patch('/api/admin/users/:id', requireAuth, requireRole('ADMIN'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).optional(),
      role: z.enum(['ADMIN', 'RECEPCAO', 'FISIOTERAPEUTA', 'TV']).optional(),
      specialty: z.string().nullable().optional(),
      active: z.boolean().optional(),
      password: z.string().min(4).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos para atualização.' });
      return;
    }
    const existing = await db.query('SELECT * FROM users WHERE id = $1', [req.params.id]);
    if (!existing.rows[0]) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }
    const d = parsed.data;
    const current = existing.rows[0];
    await db.query(
      `UPDATE users SET name = $2, role = $3, specialty = $4, active = $5, password_hash = $6 WHERE id = $1`,
      [
        req.params.id,
        d.name ?? current.name,
        d.role ?? current.role,
        d.specialty !== undefined ? d.specialty : current.specialty,
        d.active !== undefined ? d.active : current.active,
        d.password ? hashPassword(d.password) : current.password_hash,
      ]
    );
    const updated = await db.query('SELECT * FROM users WHERE id = $1', [req.params.id]);
    await broadcastSnapshot();
    res.json({ user: mapUserRow(updated.rows[0]) });
  });

  app.get('/api/admin/rooms', requireAuth, requireRole('ADMIN'), async (_req, res) => {
    const roomsRes = await db.query('SELECT * FROM rooms ORDER BY code ASC');
    res.json({ rooms: roomsRes.rows.map(mapRoomRow) });
  });

  app.post('/api/admin/rooms', requireAuth, requireRole('ADMIN'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(2),
      code: z.string().min(2),
      description: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos para sala.' });
      return;
    }
    const id = crypto.randomUUID();
    await db.query(
      `INSERT INTO rooms (id, name, code, description, active) VALUES ($1, $2, $3, $4, TRUE)`,
      [id, parsed.data.name.trim(), parsed.data.code.trim().toUpperCase(), parsed.data.description ?? null]
    );
    const created = await db.query('SELECT * FROM rooms WHERE id = $1', [id]);
    await broadcastSnapshot();
    res.status(201).json({ room: mapRoomRow(created.rows[0]) });
  });

  app.patch('/api/admin/rooms/:id', requireAuth, requireRole('ADMIN'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).optional(),
      code: z.string().min(2).optional(),
      description: z.string().nullable().optional(),
      active: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos.' });
      return;
    }
    const existing = await db.query('SELECT * FROM rooms WHERE id = $1', [req.params.id]);
    if (!existing.rows[0]) {
      res.status(404).json({ error: 'Sala não encontrada.' });
      return;
    }
    const cur = existing.rows[0];
    const d = parsed.data;
    await db.query(
      `UPDATE rooms SET name = $2, code = $3, description = $4, active = $5 WHERE id = $1`,
      [
        req.params.id,
        d.name ?? cur.name,
        d.code ? d.code.toUpperCase() : cur.code,
        d.description !== undefined ? d.description : cur.description,
        d.active !== undefined ? d.active : cur.active,
      ]
    );
    const updated = await db.query('SELECT * FROM rooms WHERE id = $1', [req.params.id]);
    await broadcastSnapshot();
    res.json({ room: mapRoomRow(updated.rows[0]) });
  });

  app.get('/api/admin/settings', requireAuth, requireRole('ADMIN'), async (_req, res) => {
    const settings = await getSettings(db);
    res.json({ settings });
  });

  app.patch('/api/admin/settings', requireAuth, requireRole('ADMIN'), async (req, res) => {
    const schema = z.object({
      clinicName: z.string().min(2).optional(),
      maxRecalls: z.number().int().min(0).max(5).optional(),
      priorityQuotaBeforeNormal: z.number().int().min(1).max(10).optional(),
      normalAgingMinutes: z.number().int().min(5).max(180).optional(),
      scheduledGraceMinutes: z.number().int().min(0).max(60).optional(),
      tvSoundEnabled: z.boolean().optional(),
      tvVoiceEnabled: z.boolean().optional(),
      tvShowPatientName: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Parâmetros de configuração inválidos.' });
      return;
    }
    const cur = await getSettings(db);
    const d = parsed.data;
    const now = new Date().toISOString();
    await db.query(
      `UPDATE queue_settings
       SET clinic_name = $1,
           max_recalls = $2,
           priority_quota_before_normal = $3,
           normal_aging_minutes = $4,
           scheduled_grace_minutes = $5,
           tv_sound_enabled = $6,
           tv_voice_enabled = $7,
           tv_show_patient_name = $8,
           updated_at = $9
       WHERE id = 'default'`,
      [
        d.clinicName ?? cur.clinicName,
        d.maxRecalls ?? cur.maxRecalls,
        d.priorityQuotaBeforeNormal ?? cur.priorityQuotaBeforeNormal,
        d.normalAgingMinutes ?? cur.normalAgingMinutes,
        d.scheduledGraceMinutes ?? cur.scheduledGraceMinutes,
        d.tvSoundEnabled ?? cur.tvSoundEnabled,
        d.tvVoiceEnabled ?? cur.tvVoiceEnabled,
        d.tvShowPatientName ?? cur.tvShowPatientName,
        now,
      ]
    );
    const updated = await getSettings(db);
    broadcast({ type: 'settings:updated', payload: updated });
    await broadcastSnapshot();
    res.json({ settings: updated });
  });

  app.get('/api/admin/events', requireAuth, requireRole('ADMIN'), async (_req, res) => {
    const eventsRes = await db.query('SELECT * FROM ticket_events ORDER BY created_at DESC LIMIT 100');
    res.json({ events: eventsRes.rows.map(mapEventRow) });
  });

  app.get('/api/admin/backup', requireAuth, requireRole('ADMIN'), async (_req, res) => {
    const [usersRes, roomsRes, patientsRes, settings, ticketsRes, eventsRes] = await Promise.all([
      db.query('SELECT id, name, email, role, specialty, active, created_at FROM users ORDER BY created_at ASC'),
      db.query('SELECT * FROM rooms ORDER BY code ASC'),
      db.query('SELECT * FROM patients ORDER BY created_at ASC'),
      getSettings(db),
      db.query('SELECT * FROM tickets ORDER BY created_at ASC'),
      db.query('SELECT * FROM ticket_events ORDER BY created_at ASC'),
    ]);

    const backup = {
      exportedAt: new Date().toISOString(),
      version: 1,
      settings,
      users: usersRes.rows.map(mapUserRow),
      rooms: roomsRes.rows.map(mapRoomRow),
      patients: patientsRes.rows.map(mapPatientRow),
      tickets: ticketsRes.rows,
      events: eventsRes.rows.map(mapEventRow),
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="backup-vida-ativa-${new Date().toISOString().slice(0, 10)}.json"`);
    res.send(JSON.stringify(backup, null, 2));
  });

  // Serve built frontend in production if available
  const webDistDir = path.resolve(process.cwd(), '../web/dist');
  if (fs.existsSync(webDistDir)) {
    app.use(express.static(webDistDir));
    app.get(/^(?!\/api|\/ws).*/, (_req, res) => {
      res.sendFile(path.join(webDistDir, 'index.html'));
    });
  }

  // Error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof QueueRuleError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    const message = err instanceof Error ? err.message : 'Erro interno do servidor.';
    console.error('[API Error]', err);
    res.status(500).json({ error: message });
  });

  return { app, server, wss };
}
