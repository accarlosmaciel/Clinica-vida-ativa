import crypto from 'node:crypto';
import {
  DEFAULT_QUEUE_SETTINGS,
  canRecallTicket,
  canTransitionTicket,
  formatTicketCode,
  nextConsecutivePriorityCount,
  rankWaitingTickets,
  selectNextTicketForPhysio,
  type OutboxMutation,
  type Patient,
  type PriorityReason,
  type PriorityType,
  type QueueSettings,
  type QueueSnapshot,
  type ReportsSummary,
  type Room,
  type SyncMutationResult,
  type Ticket,
  type TicketEvent,
  type User,
  type UserRole,
} from '@vida-ativa/shared';
import type { Database, DbClient } from './db.js';

export interface ActorInfo {
  userId: string;
  name: string;
  role: UserRole;
}

function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  return new Date(String(val)).toISOString();
}

function toNullableIso(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  return new Date(String(val)).toISOString();
}

export function mapUserRow(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    role: row.role as UserRole,
    specialty: row.specialty ? String(row.specialty) : null,
    active: Boolean(row.active),
    createdAt: toIso(row.created_at),
  };
}

export function mapRoomRow(row: Record<string, unknown>): Room {
  return {
    id: String(row.id),
    name: String(row.name),
    code: String(row.code),
    description: row.description ? String(row.description) : null,
    active: Boolean(row.active),
    createdAt: toIso(row.created_at),
  };
}

export function mapPatientRow(row: Record<string, unknown>): Patient {
  return {
    id: String(row.id),
    name: String(row.name),
    cpf: row.cpf ? String(row.cpf) : null,
    phone: row.phone ? String(row.phone) : null,
    birthDate: row.birth_date ? String(row.birth_date) : null,
    defaultPriority: (row.default_priority as PriorityType) ?? 'NORMAL',
    defaultPriorityReason: row.default_priority_reason ? (String(row.default_priority_reason) as PriorityReason) : null,
    notes: row.notes ? String(row.notes) : null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapSettingsRow(row: Record<string, unknown> | undefined): QueueSettings {
  if (!row) return { ...DEFAULT_QUEUE_SETTINGS };
  return {
    id: String(row.id),
    clinicName: String(row.clinic_name),
    maxRecalls: Number(row.max_recalls),
    priorityQuotaBeforeNormal: Number(row.priority_quota_before_normal),
    normalAgingMinutes: Number(row.normal_aging_minutes),
    scheduledGraceMinutes: Number(row.scheduled_grace_minutes),
    tvSoundEnabled: Boolean(row.tv_sound_enabled),
    tvVoiceEnabled: Boolean(row.tv_voice_enabled),
    tvShowPatientName: Boolean(row.tv_show_patient_name),
    consecutivePriorityCalls: Number(row.consecutive_priority_calls),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapTicketRow(row: Record<string, unknown>): Ticket {
  return {
    id: String(row.id),
    code: String(row.code),
    patientId: row.patient_id ? String(row.patient_id) : null,
    patientName: String(row.patient_name),
    priorityType: row.priority_type as PriorityType,
    priorityReason: row.priority_reason ? (String(row.priority_reason) as PriorityReason) : null,
    scheduledTime: toNullableIso(row.scheduled_time),
    assignedPhysioId: row.assigned_physio_id ? String(row.assigned_physio_id) : null,
    assignedPhysioName: row.assigned_physio_name ? String(row.assigned_physio_name) : null,
    roomId: row.room_id ? String(row.room_id) : null,
    roomName: row.room_name ? String(row.room_name) : null,
    calledByPhysioId: row.called_by_physio_id ? String(row.called_by_physio_id) : null,
    calledByPhysioName: row.called_by_physio_name ? String(row.called_by_physio_name) : null,
    status: row.status as Ticket['status'],
    callCount: Number(row.call_count),
    manualOrder: row.manual_order !== null && row.manual_order !== undefined ? Number(row.manual_order) : null,
    notes: row.notes ? String(row.notes) : null,
    version: Number(row.version),
    createdAt: toIso(row.created_at),
    calledAt: toNullableIso(row.called_at),
    startedAt: toNullableIso(row.started_at),
    finishedAt: toNullableIso(row.finished_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapEventRow(row: Record<string, unknown>): TicketEvent {
  return {
    id: String(row.id),
    ticketId: String(row.ticket_id),
    ticketCode: String(row.ticket_code),
    action: row.action as TicketEvent['action'],
    actorUserId: row.actor_user_id ? String(row.actor_user_id) : null,
    actorName: row.actor_name ? String(row.actor_name) : null,
    roomId: row.room_id ? String(row.room_id) : null,
    roomName: row.room_name ? String(row.room_name) : null,
    details: row.details ? String(row.details) : null,
    createdAt: toIso(row.created_at),
  };
}

const TICKET_SELECT = `
  SELECT t.*,
    ap.name AS assigned_physio_name,
    cp.name AS called_by_physio_name,
    r.name AS room_name
  FROM tickets t
  LEFT JOIN users ap ON ap.id = t.assigned_physio_id
  LEFT JOIN users cp ON cp.id = t.called_by_physio_id
  LEFT JOIN rooms r ON r.id = t.room_id
`;

async function getTicketById(db: DbClient, id: string): Promise<Ticket | null> {
  const res = await db.query(`${TICKET_SELECT} WHERE t.id = $1`, [id]);
  return res.rows[0] ? mapTicketRow(res.rows[0]) : null;
}

export async function getSettings(db: DbClient): Promise<QueueSettings> {
  const res = await db.query('SELECT * FROM queue_settings WHERE id = $1', ['default']);
  return mapSettingsRow(res.rows[0]);
}

async function recordEvent(
  db: DbClient,
  params: {
    ticketId: string;
    ticketCode: string;
    action: TicketEvent['action'];
    actor: ActorInfo;
    roomId?: string | null;
    roomName?: string | null;
    details?: string | null;
  }
): Promise<void> {
  await db.query(
    `INSERT INTO ticket_events (id, ticket_id, ticket_code, action, actor_user_id, actor_name, room_id, room_name, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      crypto.randomUUID(),
      params.ticketId,
      params.ticketCode,
      params.action,
      params.actor.userId,
      params.actor.name,
      params.roomId ?? null,
      params.roomName ?? null,
      params.details ?? null,
    ]
  );
}

async function nextTicketCode(db: DbClient, priorityType: PriorityType): Promise<string> {
  const todayKey = new Date().toISOString().slice(0, 10);
  const counterKey = `${todayKey}:${priorityType}`;
  await db.query(
    `INSERT INTO daily_counters (counter_key, seq) VALUES ($1, 0) ON CONFLICT (counter_key) DO NOTHING`,
    [counterKey]
  );
  const updated = await db.query<{ seq: number }>(
    `UPDATE daily_counters SET seq = seq + 1 WHERE counter_key = $1 RETURNING seq`,
    [counterKey]
  );
  const seq = Number(updated.rows[0]?.seq ?? 1);
  return formatTicketCode(priorityType, seq, false);
}

export async function getSnapshot(db: DbClient): Promise<QueueSnapshot> {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const [ticketsRes, roomsRes, physiosRes, settings, eventsRes] = await Promise.all([
    db.query(
      `${TICKET_SELECT}
       WHERE t.status IN ('AGUARDANDO', 'CHAMANDO', 'EM_ATENDIMENTO', 'AUSENTE')
          OR t.created_at >= $1
       ORDER BY t.created_at ASC`,
      [startOfDay.toISOString()]
    ),
    db.query('SELECT * FROM rooms WHERE active = TRUE ORDER BY code ASC'),
    db.query(
      `SELECT id, name, specialty, active FROM users WHERE role = 'FISIOTERAPEUTA' AND active = TRUE ORDER BY name ASC`
    ),
    getSettings(db),
    db.query('SELECT * FROM ticket_events ORDER BY created_at DESC LIMIT 40'),
  ]);

  return {
    tickets: ticketsRes.rows.map(mapTicketRow),
    rooms: roomsRes.rows.map(mapRoomRow),
    physios: physiosRes.rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      specialty: r.specialty ? String(r.specialty) : null,
      active: Boolean(r.active),
    })),
    settings,
    recentEvents: eventsRes.rows.map(mapEventRow),
    serverTime: new Date().toISOString(),
  };
}

export interface CreateTicketInput {
  id?: string;
  preferredCode?: string;
  patientId?: string | null;
  patientName: string;
  priorityType: PriorityType;
  priorityReason?: PriorityReason | null;
  scheduledTime?: string | null;
  assignedPhysioId?: string | null;
  notes?: string | null;
}

export async function createTicket(db: Database, actor: ActorInfo, input: CreateTicketInput): Promise<Ticket> {
  return db.withTransaction(async (tx) => {
    const id = input.id || crypto.randomUUID();
    const existing = await getTicketById(tx, id);
    if (existing) return existing;

    const code = input.preferredCode?.trim() || (await nextTicketCode(tx, input.priorityType));
    const now = new Date().toISOString();

    await tx.query(
      `INSERT INTO tickets (
        id, code, patient_id, patient_name, priority_type, priority_reason,
        scheduled_time, assigned_physio_id, status, call_count, notes, version, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'AGUARDANDO', 0, $9, 1, $10, $10)`,
      [
        id,
        code,
        input.patientId ?? null,
        input.patientName.trim(),
        input.priorityType,
        input.priorityReason ?? null,
        input.scheduledTime ?? null,
        input.assignedPhysioId ?? null,
        input.notes ?? null,
        now,
      ]
    );

    await recordEvent(tx, {
      ticketId: id,
      ticketCode: code,
      action: 'CREATED',
      actor,
      details: `Senha emitida (${input.priorityType})`,
    });

    const created = await getTicketById(tx, id);
    if (!created) throw new Error('Falha ao carregar senha criada.');
    return created;
  });
}

export class QueueRuleError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 409) {
    super(message);
    this.statusCode = statusCode;
  }
}

export async function callTicket(
  db: Database,
  actor: ActorInfo,
  input: { physioId: string; roomId: string; ticketId?: string; baseVersion?: number | null }
): Promise<Ticket> {
  return db.withTransaction(async (tx) => {
    const roomRes = await tx.query('SELECT * FROM rooms WHERE id = $1 AND active = TRUE', [input.roomId]);
    const room = roomRes.rows[0] ? mapRoomRow(roomRes.rows[0]) : null;
    if (!room) throw new QueueRuleError('Sala selecionada não encontrada ou inativa.', 400);

    const settings = await getSettings(tx);

    let target: Ticket | null = null;
    if (input.ticketId) {
      target = await getTicketById(tx, input.ticketId);
      if (!target) throw new QueueRuleError('Senha não encontrada.', 404);
      if (target.status !== 'AGUARDANDO') {
        throw new QueueRuleError(`Esta senha já está em status ${target.status}.`, 409);
      }
      if (input.baseVersion !== undefined && input.baseVersion !== null && target.version !== input.baseVersion) {
        throw new QueueRuleError('A senha foi alterada por outro terminal.', 409);
      }
    } else {
      const waitingRes = await tx.query(`${TICKET_SELECT} WHERE t.status = 'AGUARDANDO'`);
      const waiting = waitingRes.rows.map(mapTicketRow);
      const ranked = selectNextTicketForPhysio(waiting, settings, input.physioId);
      if (!ranked) {
        throw new QueueRuleError('Não há pacientes aguardando na fila disponível.', 404);
      }
      target = ranked.ticket;
    }

    const now = new Date().toISOString();
    await tx.query(
      `UPDATE tickets
       SET status = 'CHAMANDO',
           room_id = $2,
           called_by_physio_id = $3,
           call_count = call_count + 1,
           manual_order = NULL,
           called_at = $4,
           updated_at = $4,
           version = version + 1
       WHERE id = $1`,
      [target.id, room.id, input.physioId, now]
    );

    const nextConsec = nextConsecutivePriorityCount(settings.consecutivePriorityCalls, target.priorityType);
    await tx.query(
      `UPDATE queue_settings SET consecutive_priority_calls = $1, updated_at = $2 WHERE id = 'default'`,
      [nextConsec, now]
    );

    await recordEvent(tx, {
      ticketId: target.id,
      ticketCode: target.code,
      action: 'CALLED',
      actor,
      roomId: room.id,
      roomName: room.name,
      details: `Chamada #1 para ${room.name}`,
    });

    const updated = await getTicketById(tx, target.id);
    if (!updated) throw new Error('Falha ao atualizar senha chamada.');
    return updated;
  });
}

export async function recallTicket(
  db: Database,
  actor: ActorInfo,
  input: { ticketId: string; roomId?: string | null }
): Promise<Ticket> {
  return db.withTransaction(async (tx) => {
    const target = await getTicketById(tx, input.ticketId);
    if (!target) throw new QueueRuleError('Senha não encontrada.', 404);
    const settings = await getSettings(tx);

    if (!canRecallTicket(target, settings)) {
      throw new QueueRuleError(
        `Limite de ${settings.maxRecalls} rechamadas atingido (total de ${1 + settings.maxRecalls} chamadas). Registre ausência ou reative na recepção.`,
        409
      );
    }

    const roomId = input.roomId || target.roomId;
    let roomName = target.roomName ?? null;
    if (roomId) {
      const roomRes = await tx.query('SELECT name FROM rooms WHERE id = $1', [roomId]);
      if (roomRes.rows[0]) roomName = String(roomRes.rows[0].name);
    }

    const now = new Date().toISOString();
    const newCount = target.callCount + 1;
    await tx.query(
      `UPDATE tickets
       SET call_count = $2,
           room_id = $3,
           called_at = $4,
           updated_at = $4,
           version = version + 1
       WHERE id = $1`,
      [target.id, newCount, roomId, now]
    );

    await recordEvent(tx, {
      ticketId: target.id,
      ticketCode: target.code,
      action: 'RECALLED',
      actor,
      roomId,
      roomName,
      details: `Rechamada (${newCount}/${1 + settings.maxRecalls})`,
    });

    const updated = await getTicketById(tx, target.id);
    if (!updated) throw new Error('Falha ao rechamar senha.');
    return updated;
  });
}

export async function transitionTicketStatus(
  db: Database,
  actor: ActorInfo,
  input: {
    ticketId: string;
    targetStatus: 'EM_ATENDIMENTO' | 'FINALIZADO' | 'AUSENTE' | 'AGUARDANDO' | 'CANCELADO';
    details?: string;
    baseVersion?: number | null;
  }
): Promise<Ticket> {
  return db.withTransaction(async (tx) => {
    const target = await getTicketById(tx, input.ticketId);
    if (!target) throw new QueueRuleError('Senha não encontrada.', 404);

    if (!canTransitionTicket(target.status, input.targetStatus)) {
      throw new QueueRuleError(
        `Transição inválida de ${target.status} para ${input.targetStatus}.`,
        409
      );
    }

    if (input.baseVersion !== undefined && input.baseVersion !== null && target.version !== input.baseVersion) {
      throw new QueueRuleError('A senha foi modificada por outro usuário antes da sincronização.', 409);
    }

    const now = new Date().toISOString();
    let action: TicketEvent['action'] = 'UPDATED';

    if (input.targetStatus === 'EM_ATENDIMENTO') {
      action = 'STARTED';
      await tx.query(
        `UPDATE tickets SET status = 'EM_ATENDIMENTO', started_at = COALESCE(started_at, $2), updated_at = $2, version = version + 1 WHERE id = $1`,
        [target.id, now]
      );
    } else if (input.targetStatus === 'FINALIZADO') {
      action = 'FINISHED';
      await tx.query(
        `UPDATE tickets SET status = 'FINALIZADO', finished_at = $2, updated_at = $2, version = version + 1 WHERE id = $1`,
        [target.id, now]
      );
    } else if (input.targetStatus === 'AUSENTE') {
      action = 'ABSENT';
      await tx.query(
        `UPDATE tickets SET status = 'AUSENTE', updated_at = $2, version = version + 1 WHERE id = $1`,
        [target.id, now]
      );
    } else if (input.targetStatus === 'AGUARDANDO') {
      action = 'REACTIVATED';
      await tx.query(
        `UPDATE tickets
         SET status = 'AGUARDANDO',
             room_id = NULL,
             called_by_physio_id = NULL,
             call_count = 0,
             called_at = NULL,
             manual_order = NULL,
             updated_at = $2,
             version = version + 1
         WHERE id = $1`,
        [target.id, now]
      );
    } else if (input.targetStatus === 'CANCELADO') {
      action = 'CANCELLED';
      await tx.query(
        `UPDATE tickets SET status = 'CANCELADO', updated_at = $2, version = version + 1 WHERE id = $1`,
        [target.id, now]
      );
    }

    await recordEvent(tx, {
      ticketId: target.id,
      ticketCode: target.code,
      action,
      actor,
      roomId: target.roomId,
      roomName: target.roomName ?? null,
      details: input.details ?? null,
    });

    const updated = await getTicketById(tx, target.id);
    if (!updated) throw new Error('Falha ao atualizar status da senha.');
    return updated;
  });
}

export async function reorderWaitingTicket(
  db: Database,
  actor: ActorInfo,
  input: { ticketId: string; direction: 'UP' | 'DOWN' | 'TOP' | 'CLEAR' }
): Promise<Ticket> {
  return db.withTransaction(async (tx) => {
    const target = await getTicketById(tx, input.ticketId);
    if (!target) throw new QueueRuleError('Senha não encontrada.', 404);
    if (target.status !== 'AGUARDANDO') {
      throw new QueueRuleError('Somente senhas aguardando podem ser reordenadas.', 409);
    }

    const now = new Date().toISOString();
    if (input.direction === 'CLEAR') {
      await tx.query(
        `UPDATE tickets SET manual_order = NULL, updated_at = $2, version = version + 1 WHERE id = $1`,
        [target.id, now]
      );
    } else {
      const settings = await getSettings(tx);
      const waitingRes = await tx.query(`${TICKET_SELECT} WHERE t.status = 'AGUARDANDO'`);
      const ranked = rankWaitingTickets(waitingRes.rows.map(mapTicketRow), settings);
      const idx = ranked.findIndex((r) => r.ticket.id === target.id);
      if (idx === -1) throw new QueueRuleError('Senha não encontrada na fila de espera.', 404);

      const orderedIds = ranked.map((r) => r.ticket.id);
      if (input.direction === 'TOP' && idx > 0) {
        orderedIds.splice(idx, 1);
        orderedIds.unshift(target.id);
      } else if (input.direction === 'UP' && idx > 0) {
        [orderedIds[idx - 1], orderedIds[idx]] = [orderedIds[idx], orderedIds[idx - 1]];
      } else if (input.direction === 'DOWN' && idx < orderedIds.length - 1) {
        [orderedIds[idx + 1], orderedIds[idx]] = [orderedIds[idx], orderedIds[idx + 1]];
      }

      for (let i = 0; i < orderedIds.length; i++) {
        await tx.query(
          `UPDATE tickets SET manual_order = $2, updated_at = $3 WHERE id = $1`,
          [orderedIds[i], (i + 1) * 10, now]
        );
      }
      await tx.query(`UPDATE tickets SET version = version + 1 WHERE id = $1`, [target.id]);
    }

    await recordEvent(tx, {
      ticketId: target.id,
      ticketCode: target.code,
      action: 'REORDERED',
      actor,
      details: `Reordenação manual (${input.direction})`,
    });

    const updated = await getTicketById(tx, target.id);
    if (!updated) throw new Error('Falha ao reordenar senha.');
    return updated;
  });
}

export async function applyMutationBatch(
  db: Database,
  actor: ActorInfo,
  mutations: OutboxMutation[]
): Promise<SyncMutationResult[]> {
  const results: SyncMutationResult[] = [];

  for (const mut of mutations) {
    const dupCheck = await db.query<{ result_status: string }>(
      `SELECT result_status FROM processed_mutations WHERE client_mutation_id = $1`,
      [mut.clientMutationId]
    );
    if (dupCheck.rows[0]) {
      const existingTicket = await getTicketById(db, mut.entityId);
      results.push({
        clientMutationId: mut.clientMutationId,
        status: 'DUPLICATE_IGNORED',
        ticket: existingTicket ?? undefined,
      });
      continue;
    }

    try {
      let ticket: Ticket | undefined;
      let patient: Patient | undefined;
      const p = mut.payload;

      switch (mut.action) {
        case 'PATIENT_CREATE': {
          const patId = String(p.id || mut.entityId || crypto.randomUUID());
          const now = new Date().toISOString();
          await db.query(
            `INSERT INTO patients (id, name, cpf, phone, birth_date, default_priority, default_priority_reason, notes, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
             ON CONFLICT (id) DO UPDATE SET
               name = EXCLUDED.name,
               phone = COALESCE(EXCLUDED.phone, patients.phone),
               notes = COALESCE(EXCLUDED.notes, patients.notes),
               updated_at = EXCLUDED.updated_at`,
            [
              patId,
              String(p.name || 'Paciente'),
              p.cpf ? String(p.cpf) : null,
              p.phone ? String(p.phone) : null,
              p.birthDate ? String(p.birthDate) : null,
              (p.defaultPriority as PriorityType) || 'NORMAL',
              p.defaultPriorityReason ? String(p.defaultPriorityReason) : null,
              p.notes ? String(p.notes) : null,
              now,
            ]
          );
          const row = await db.query('SELECT * FROM patients WHERE id = $1', [patId]);
          if (row.rows[0]) patient = mapPatientRow(row.rows[0]);
          break;
        }
        case 'TICKET_CREATE': {
          ticket = await createTicket(db, actor, {
            id: mut.entityId,
            preferredCode: p.code ? String(p.code) : undefined,
            patientId: p.patientId ? String(p.patientId) : null,
            patientName: String(p.patientName || 'Paciente'),
            priorityType: (p.priorityType as PriorityType) || 'NORMAL',
            priorityReason: p.priorityReason ? (String(p.priorityReason) as PriorityReason) : null,
            scheduledTime: p.scheduledTime ? String(p.scheduledTime) : null,
            assignedPhysioId: p.assignedPhysioId ? String(p.assignedPhysioId) : null,
            notes: p.notes ? String(p.notes) : null,
          });
          break;
        }
        case 'TICKET_CALL': {
          ticket = await callTicket(db, actor, {
            physioId: String(p.physioId || actor.userId),
            roomId: String(p.roomId),
            ticketId: mut.entityId || undefined,
            baseVersion: mut.baseVersion,
          });
          break;
        }
        case 'TICKET_RECALL': {
          ticket = await recallTicket(db, actor, {
            ticketId: mut.entityId,
            roomId: p.roomId ? String(p.roomId) : undefined,
          });
          break;
        }
        case 'TICKET_START': {
          ticket = await transitionTicketStatus(db, actor, {
            ticketId: mut.entityId,
            targetStatus: 'EM_ATENDIMENTO',
            baseVersion: mut.baseVersion,
          });
          break;
        }
        case 'TICKET_FINISH': {
          ticket = await transitionTicketStatus(db, actor, {
            ticketId: mut.entityId,
            targetStatus: 'FINALIZADO',
            baseVersion: mut.baseVersion,
          });
          break;
        }
        case 'TICKET_ABSENT': {
          ticket = await transitionTicketStatus(db, actor, {
            ticketId: mut.entityId,
            targetStatus: 'AUSENTE',
            details: p.details ? String(p.details) : 'Paciente ausente ao chamado',
            baseVersion: mut.baseVersion,
          });
          break;
        }
        case 'TICKET_REACTIVATE': {
          ticket = await transitionTicketStatus(db, actor, {
            ticketId: mut.entityId,
            targetStatus: 'AGUARDANDO',
            details: 'Reativado na fila pela recepção',
            baseVersion: mut.baseVersion,
          });
          break;
        }
        case 'TICKET_CANCEL': {
          ticket = await transitionTicketStatus(db, actor, {
            ticketId: mut.entityId,
            targetStatus: 'CANCELADO',
            details: 'Cancelado pela recepção',
            baseVersion: mut.baseVersion,
          });
          break;
        }
        case 'TICKET_REORDER': {
          ticket = await reorderWaitingTicket(db, actor, {
            ticketId: mut.entityId,
            direction: (p.direction as 'UP' | 'DOWN' | 'TOP' | 'CLEAR') || 'TOP',
          });
          break;
        }
        default:
          throw new QueueRuleError(`Ação desconhecida: ${mut.action}`, 400);
      }

      await db.query(
        `INSERT INTO processed_mutations (client_mutation_id, action, entity_id, result_status)
         VALUES ($1, $2, $3, 'APPLIED') ON CONFLICT DO NOTHING`,
        [mut.clientMutationId, mut.action, mut.entityId]
      );

      results.push({
        clientMutationId: mut.clientMutationId,
        status: 'APPLIED',
        ticket,
        patient,
      });
    } catch (err) {
      const currentTicket = mut.entityId ? await getTicketById(db, mut.entityId) : null;
      const status = err instanceof QueueRuleError && err.statusCode === 409 ? 'CONFLICT_RESOLVED' : 'REJECTED';
      const reason = err instanceof Error ? err.message : 'Erro ao processar mutação offline.';

      await db.query(
        `INSERT INTO processed_mutations (client_mutation_id, action, entity_id, result_status)
         VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [mut.clientMutationId, mut.action, mut.entityId, status]
      );

      results.push({
        clientMutationId: mut.clientMutationId,
        status,
        reason,
        ticket: currentTicket ?? undefined,
      });
    }
  }

  return results;
}

export async function buildReportsSummary(db: DbClient, fromIso: string, toIso: string): Promise<ReportsSummary> {
  const res = await db.query(
    `${TICKET_SELECT} WHERE t.created_at >= $1 AND t.created_at <= $2 ORDER BY t.created_at ASC`,
    [fromIso, toIso]
  );
  const tickets = res.rows.map(mapTicketRow);

  const finished = tickets.filter((t) => t.status === 'FINALIZADO');
  const absent = tickets.filter((t) => t.status === 'AUSENTE');
  const cancelled = tickets.filter((t) => t.status === 'CANCELADO');
  const waitingNow = tickets.filter((t) => t.status === 'AGUARDANDO');

  const waitDurations = tickets
    .filter((t) => t.calledAt || t.startedAt)
    .map((t) => {
      const startRef = Date.parse(t.startedAt || t.calledAt || t.createdAt);
      const created = Date.parse(t.createdAt);
      return Math.max(0, (startRef - created) / 60000);
    });

  const sessionDurations = finished
    .filter((t) => t.startedAt && t.finishedAt)
    .map((t) => Math.max(0, (Date.parse(t.finishedAt!) - Date.parse(t.startedAt!)) / 60000));

  const avg = (arr: number[]) => (arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)) : 0);

  const activeEligible = tickets.filter((t) => t.status !== 'CANCELADO');
  const absentRatePercent = activeEligible.length
    ? Number(((absent.length / activeEligible.length) * 100).toFixed(1))
    : 0;

  const priorities: PriorityType[] = ['PRIORITARIO', 'AGENDADO', 'NORMAL'];
  const byPriority = priorities.map((pt) => {
    const group = tickets.filter((t) => t.priorityType === pt);
    const groupWaits = group
      .filter((t) => t.calledAt || t.startedAt)
      .map((t) => Math.max(0, (Date.parse(t.startedAt || t.calledAt!) - Date.parse(t.createdAt)) / 60000));
    return {
      priorityType: pt,
      total: group.length,
      finished: group.filter((t) => t.status === 'FINALIZADO').length,
      absent: group.filter((t) => t.status === 'AUSENTE').length,
      avgWaitMinutes: avg(groupWaits),
    };
  });

  const physiosRes = await db.query(
    `SELECT id, name FROM users WHERE role = 'FISIOTERAPEUTA' ORDER BY name ASC`
  );
  const byPhysio = physiosRes.rows.map((p) => {
    const id = String(p.id);
    const name = String(p.name);
    const physioFinished = finished.filter((t) => t.calledByPhysioId === id);
    const physioAbsent = absent.filter((t) => t.calledByPhysioId === id);
    const physioDurations = physioFinished
      .filter((t) => t.startedAt && t.finishedAt)
      .map((t) => Math.max(0, (Date.parse(t.finishedAt!) - Date.parse(t.startedAt!)) / 60000));
    return {
      physioId: id,
      physioName: name,
      finishedCount: physioFinished.length,
      absentCount: physioAbsent.length,
      avgDurationMinutes: avg(physioDurations),
    };
  });

  const hourMap = new Map<number, { total: number; finished: number }>();
  for (let h = 7; h <= 20; h++) {
    hourMap.set(h, { total: 0, finished: 0 });
  }
  for (const t of tickets) {
    const h = new Date(t.createdAt).getHours();
    const entry = hourMap.get(h) || { total: 0, finished: 0 };
    entry.total += 1;
    if (t.status === 'FINALIZADO') entry.finished += 1;
    hourMap.set(h, entry);
  }
  const peakHours = Array.from(hourMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([hour, counts]) => ({
      hour,
      label: `${String(hour).padStart(2, '0')}h`,
      total: counts.total,
      finished: counts.finished,
    }));

  return {
    from: fromIso,
    to: toIso,
    totalTickets: tickets.length,
    finishedCount: finished.length,
    absentCount: absent.length,
    cancelledCount: cancelled.length,
    waitingNowCount: waitingNow.length,
    avgWaitMinutes: avg(waitDurations),
    avgDurationMinutes: avg(sessionDurations),
    absentRatePercent,
    byPriority,
    byPhysio,
    peakHours,
  };
}
