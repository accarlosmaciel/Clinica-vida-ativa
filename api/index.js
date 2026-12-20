"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/vercel.ts
var vercel_exports = {};
__export(vercel_exports, {
  default: () => handler
});
module.exports = __toCommonJS(vercel_exports);

// src/app.ts
var import_node_crypto3 = __toESM(require("node:crypto"), 1);
var import_node_fs = __toESM(require("node:fs"), 1);
var import_node_http = __toESM(require("node:http"), 1);
var import_node_path = __toESM(require("node:path"), 1);
var import_cors = __toESM(require("cors"), 1);
var import_express = __toESM(require("express"), 1);
var import_ws = require("ws");
var import_zod = require("zod");

// src/queueService.ts
var import_node_crypto = __toESM(require("node:crypto"), 1);

// ../../packages/shared/dist/queueEngine.js
var DEFAULT_QUEUE_SETTINGS = {
  id: "default",
  clinicName: "Cl\xEDnica Vida Ativa",
  maxRecalls: 2,
  priorityQuotaBeforeNormal: 2,
  normalAgingMinutes: 30,
  scheduledGraceMinutes: 15,
  tvSoundEnabled: true,
  tvVoiceEnabled: true,
  tvShowPatientName: true,
  consecutivePriorityCalls: 0,
  updatedAt: (/* @__PURE__ */ new Date(0)).toISOString()
};
var VALID_TICKET_TRANSITIONS = {
  AGUARDANDO: ["CHAMANDO", "CANCELADO"],
  CHAMANDO: ["CHAMANDO", "EM_ATENDIMENTO", "AUSENTE", "AGUARDANDO", "CANCELADO"],
  EM_ATENDIMENTO: ["FINALIZADO", "AUSENTE", "CANCELADO"],
  FINALIZADO: [],
  AUSENTE: ["AGUARDANDO", "CANCELADO"],
  CANCELADO: []
};
function canTransitionTicket(from, to) {
  return VALID_TICKET_TRANSITIONS[from].includes(to);
}
function canRecallTicket(ticket, settings) {
  if (ticket.status !== "CHAMANDO")
    return false;
  return ticket.callCount < 1 + settings.maxRecalls;
}
function getPriorityPrefix(priorityType) {
  switch (priorityType) {
    case "PRIORITARIO":
      return "P";
    case "AGENDADO":
      return "A";
    case "NORMAL":
    default:
      return "N";
  }
}
function formatTicketCode(priorityType, sequence, isOffline = false) {
  const prefix = getPriorityPrefix(priorityType);
  const padded = String(sequence).padStart(3, "0");
  return isOffline ? `${prefix}-OFF-${padded}` : `${prefix}-${padded}`;
}
function rankWaitingTickets(tickets, settings, nowMs = Date.now(), viewerPhysioId = null) {
  const waiting = tickets.filter((t) => t.status === "AGUARDANDO");
  const hasWaitingNormal = waiting.some((t) => t.priorityType === "NORMAL");
  const antiStarvationActive = hasWaitingNormal && settings.priorityQuotaBeforeNormal > 0 && settings.consecutivePriorityCalls >= settings.priorityQuotaBeforeNormal;
  const ranked = waiting.map((ticket) => {
    const createdMs = Date.parse(ticket.createdAt) || nowMs;
    const waitMinutes = Math.max(0, (nowMs - createdMs) / 6e4);
    const isAssignedToViewer = Boolean(viewerPhysioId && ticket.assignedPhysioId === viewerPhysioId);
    if (ticket.manualOrder !== null && ticket.manualOrder !== void 0) {
      return {
        ticket,
        effectiveTier: -1,
        waitMinutes,
        isStarvationBoosted: false,
        isAged: false,
        isAssignedToViewer
      };
    }
    if (ticket.priorityType === "NORMAL") {
      if (antiStarvationActive) {
        return {
          ticket,
          effectiveTier: 0,
          waitMinutes,
          isStarvationBoosted: true,
          isAged: waitMinutes >= settings.normalAgingMinutes,
          isAssignedToViewer
        };
      }
      if (waitMinutes >= settings.normalAgingMinutes) {
        return {
          ticket,
          effectiveTier: 1,
          waitMinutes,
          isStarvationBoosted: false,
          isAged: true,
          isAssignedToViewer
        };
      }
      return {
        ticket,
        effectiveTier: 3,
        waitMinutes,
        isStarvationBoosted: false,
        isAged: false,
        isAssignedToViewer
      };
    }
    if (ticket.priorityType === "PRIORITARIO") {
      return {
        ticket,
        effectiveTier: 1,
        waitMinutes,
        isStarvationBoosted: false,
        isAged: false,
        isAssignedToViewer
      };
    }
    let isScheduleDue = true;
    if (ticket.scheduledTime) {
      const schedMs = Date.parse(ticket.scheduledTime);
      if (!Number.isNaN(schedMs)) {
        const minutesUntilScheduled = (schedMs - nowMs) / 6e4;
        isScheduleDue = minutesUntilScheduled <= settings.scheduledGraceMinutes;
      }
    }
    return {
      ticket,
      effectiveTier: isScheduleDue ? 2 : 3,
      waitMinutes,
      isStarvationBoosted: false,
      isAged: false,
      isAssignedToViewer
    };
  });
  ranked.sort((a, b) => {
    if (a.effectiveTier === -1 && b.effectiveTier === -1) {
      const orderDiff = (a.ticket.manualOrder ?? 0) - (b.ticket.manualOrder ?? 0);
      if (orderDiff !== 0)
        return orderDiff;
    } else if (a.effectiveTier !== b.effectiveTier) {
      return a.effectiveTier - b.effectiveTier;
    }
    if (viewerPhysioId && a.isAssignedToViewer !== b.isAssignedToViewer) {
      return a.isAssignedToViewer ? -1 : 1;
    }
    if (a.ticket.priorityType === "AGENDADO" && b.ticket.priorityType === "AGENDADO") {
      const aSched = a.ticket.scheduledTime ? Date.parse(a.ticket.scheduledTime) : Number.MAX_SAFE_INTEGER;
      const bSched = b.ticket.scheduledTime ? Date.parse(b.ticket.scheduledTime) : Number.MAX_SAFE_INTEGER;
      if (!Number.isNaN(aSched) && !Number.isNaN(bSched) && aSched !== bSched) {
        return aSched - bSched;
      }
    }
    const aCreated = Date.parse(a.ticket.createdAt) || 0;
    const bCreated = Date.parse(b.ticket.createdAt) || 0;
    if (aCreated !== bCreated)
      return aCreated - bCreated;
    return a.ticket.code.localeCompare(b.ticket.code);
  });
  return ranked;
}
function selectNextTicketForPhysio(tickets, settings, physioId, nowMs = Date.now()) {
  const eligible = tickets.filter((t) => t.status === "AGUARDANDO" && (!t.assignedPhysioId || t.assignedPhysioId === physioId));
  const ranked = rankWaitingTickets(eligible, settings, nowMs, physioId);
  return ranked[0] ?? null;
}
function nextConsecutivePriorityCount(currentCount, calledPriority) {
  if (calledPriority === "NORMAL") {
    return 0;
  }
  return currentCount + 1;
}

// src/queueService.ts
function toIso(val) {
  if (!val) return (/* @__PURE__ */ new Date()).toISOString();
  if (val instanceof Date) return val.toISOString();
  return new Date(String(val)).toISOString();
}
function toNullableIso(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  return new Date(String(val)).toISOString();
}
function mapUserRow(row) {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    role: row.role,
    specialty: row.specialty ? String(row.specialty) : null,
    active: Boolean(row.active),
    createdAt: toIso(row.created_at)
  };
}
function mapRoomRow(row) {
  return {
    id: String(row.id),
    name: String(row.name),
    code: String(row.code),
    description: row.description ? String(row.description) : null,
    active: Boolean(row.active),
    createdAt: toIso(row.created_at)
  };
}
function mapPatientRow(row) {
  return {
    id: String(row.id),
    name: String(row.name),
    cpf: row.cpf ? String(row.cpf) : null,
    phone: row.phone ? String(row.phone) : null,
    birthDate: row.birth_date ? String(row.birth_date) : null,
    defaultPriority: row.default_priority ?? "NORMAL",
    defaultPriorityReason: row.default_priority_reason ? String(row.default_priority_reason) : null,
    notes: row.notes ? String(row.notes) : null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at)
  };
}
function mapSettingsRow(row) {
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
    updatedAt: toIso(row.updated_at)
  };
}
function mapTicketRow(row) {
  return {
    id: String(row.id),
    code: String(row.code),
    patientId: row.patient_id ? String(row.patient_id) : null,
    patientName: String(row.patient_name),
    priorityType: row.priority_type,
    priorityReason: row.priority_reason ? String(row.priority_reason) : null,
    scheduledTime: toNullableIso(row.scheduled_time),
    assignedPhysioId: row.assigned_physio_id ? String(row.assigned_physio_id) : null,
    assignedPhysioName: row.assigned_physio_name ? String(row.assigned_physio_name) : null,
    roomId: row.room_id ? String(row.room_id) : null,
    roomName: row.room_name ? String(row.room_name) : null,
    calledByPhysioId: row.called_by_physio_id ? String(row.called_by_physio_id) : null,
    calledByPhysioName: row.called_by_physio_name ? String(row.called_by_physio_name) : null,
    status: row.status,
    callCount: Number(row.call_count),
    manualOrder: row.manual_order !== null && row.manual_order !== void 0 ? Number(row.manual_order) : null,
    notes: row.notes ? String(row.notes) : null,
    version: Number(row.version),
    createdAt: toIso(row.created_at),
    calledAt: toNullableIso(row.called_at),
    startedAt: toNullableIso(row.started_at),
    finishedAt: toNullableIso(row.finished_at),
    updatedAt: toIso(row.updated_at)
  };
}
function mapEventRow(row) {
  return {
    id: String(row.id),
    ticketId: String(row.ticket_id),
    ticketCode: String(row.ticket_code),
    action: row.action,
    actorUserId: row.actor_user_id ? String(row.actor_user_id) : null,
    actorName: row.actor_name ? String(row.actor_name) : null,
    roomId: row.room_id ? String(row.room_id) : null,
    roomName: row.room_name ? String(row.room_name) : null,
    details: row.details ? String(row.details) : null,
    createdAt: toIso(row.created_at)
  };
}
var TICKET_SELECT = `
  SELECT t.*,
    ap.name AS assigned_physio_name,
    cp.name AS called_by_physio_name,
    r.name AS room_name
  FROM tickets t
  LEFT JOIN users ap ON ap.id = t.assigned_physio_id
  LEFT JOIN users cp ON cp.id = t.called_by_physio_id
  LEFT JOIN rooms r ON r.id = t.room_id
`;
async function getTicketById(db, id) {
  const res = await db.query(`${TICKET_SELECT} WHERE t.id = $1`, [id]);
  return res.rows[0] ? mapTicketRow(res.rows[0]) : null;
}
async function getSettings(db) {
  const res = await db.query("SELECT * FROM queue_settings WHERE id = $1", ["default"]);
  return mapSettingsRow(res.rows[0]);
}
async function recordEvent(db, params) {
  await db.query(
    `INSERT INTO ticket_events (id, ticket_id, ticket_code, action, actor_user_id, actor_name, room_id, room_name, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      import_node_crypto.default.randomUUID(),
      params.ticketId,
      params.ticketCode,
      params.action,
      params.actor.userId,
      params.actor.name,
      params.roomId ?? null,
      params.roomName ?? null,
      params.details ?? null
    ]
  );
}
async function nextTicketCode(db, priorityType) {
  const todayKey = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const counterKey = `${todayKey}:${priorityType}`;
  await db.query(
    `INSERT INTO daily_counters (counter_key, seq) VALUES ($1, 0) ON CONFLICT (counter_key) DO NOTHING`,
    [counterKey]
  );
  const updated = await db.query(
    `UPDATE daily_counters SET seq = seq + 1 WHERE counter_key = $1 RETURNING seq`,
    [counterKey]
  );
  const seq = Number(updated.rows[0]?.seq ?? 1);
  return formatTicketCode(priorityType, seq, false);
}
async function getSnapshot(db) {
  const startOfDay = /* @__PURE__ */ new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const [ticketsRes, roomsRes, physiosRes, settings, eventsRes] = await Promise.all([
    db.query(
      `${TICKET_SELECT}
       WHERE t.status IN ('AGUARDANDO', 'CHAMANDO', 'EM_ATENDIMENTO', 'AUSENTE')
          OR t.created_at >= $1
       ORDER BY t.created_at ASC`,
      [startOfDay.toISOString()]
    ),
    db.query("SELECT * FROM rooms WHERE active = TRUE ORDER BY code ASC"),
    db.query(
      `SELECT id, name, specialty, active FROM users WHERE role = 'FISIOTERAPEUTA' AND active = TRUE ORDER BY name ASC`
    ),
    getSettings(db),
    db.query("SELECT * FROM ticket_events ORDER BY created_at DESC LIMIT 40")
  ]);
  return {
    tickets: ticketsRes.rows.map(mapTicketRow),
    rooms: roomsRes.rows.map(mapRoomRow),
    physios: physiosRes.rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      specialty: r.specialty ? String(r.specialty) : null,
      active: Boolean(r.active)
    })),
    settings,
    recentEvents: eventsRes.rows.map(mapEventRow),
    serverTime: (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function createTicket(db, actor, input) {
  return db.withTransaction(async (tx) => {
    const id = input.id || import_node_crypto.default.randomUUID();
    const existing = await getTicketById(tx, id);
    if (existing) return existing;
    const code = input.preferredCode?.trim() || await nextTicketCode(tx, input.priorityType);
    const now = (/* @__PURE__ */ new Date()).toISOString();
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
        now
      ]
    );
    await recordEvent(tx, {
      ticketId: id,
      ticketCode: code,
      action: "CREATED",
      actor,
      details: `Senha emitida (${input.priorityType})`
    });
    const created = await getTicketById(tx, id);
    if (!created) throw new Error("Falha ao carregar senha criada.");
    return created;
  });
}
var QueueRuleError = class extends Error {
  statusCode;
  constructor(message, statusCode = 409) {
    super(message);
    this.statusCode = statusCode;
  }
};
async function callTicket(db, actor, input) {
  return db.withTransaction(async (tx) => {
    const roomRes = await tx.query("SELECT * FROM rooms WHERE id = $1 AND active = TRUE", [input.roomId]);
    const room = roomRes.rows[0] ? mapRoomRow(roomRes.rows[0]) : null;
    if (!room) throw new QueueRuleError("Sala selecionada n\xE3o encontrada ou inativa.", 400);
    const settings = await getSettings(tx);
    let target = null;
    if (input.ticketId) {
      target = await getTicketById(tx, input.ticketId);
      if (!target) throw new QueueRuleError("Senha n\xE3o encontrada.", 404);
      if (target.status !== "AGUARDANDO") {
        throw new QueueRuleError(`Esta senha j\xE1 est\xE1 em status ${target.status}.`, 409);
      }
      if (input.baseVersion !== void 0 && input.baseVersion !== null && target.version !== input.baseVersion) {
        throw new QueueRuleError("A senha foi alterada por outro terminal.", 409);
      }
    } else {
      const waitingRes = await tx.query(`${TICKET_SELECT} WHERE t.status = 'AGUARDANDO'`);
      const waiting = waitingRes.rows.map(mapTicketRow);
      const ranked = selectNextTicketForPhysio(waiting, settings, input.physioId);
      if (!ranked) {
        throw new QueueRuleError("N\xE3o h\xE1 pacientes aguardando na fila dispon\xEDvel.", 404);
      }
      target = ranked.ticket;
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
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
      action: "CALLED",
      actor,
      roomId: room.id,
      roomName: room.name,
      details: `Chamada #1 para ${room.name}`
    });
    const updated = await getTicketById(tx, target.id);
    if (!updated) throw new Error("Falha ao atualizar senha chamada.");
    return updated;
  });
}
async function recallTicket(db, actor, input) {
  return db.withTransaction(async (tx) => {
    const target = await getTicketById(tx, input.ticketId);
    if (!target) throw new QueueRuleError("Senha n\xE3o encontrada.", 404);
    const settings = await getSettings(tx);
    if (!canRecallTicket(target, settings)) {
      throw new QueueRuleError(
        `Limite de ${settings.maxRecalls} rechamadas atingido (total de ${1 + settings.maxRecalls} chamadas). Registre aus\xEAncia ou reative na recep\xE7\xE3o.`,
        409
      );
    }
    const roomId = input.roomId || target.roomId;
    let roomName = target.roomName ?? null;
    if (roomId) {
      const roomRes = await tx.query("SELECT name FROM rooms WHERE id = $1", [roomId]);
      if (roomRes.rows[0]) roomName = String(roomRes.rows[0].name);
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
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
      action: "RECALLED",
      actor,
      roomId,
      roomName,
      details: `Rechamada (${newCount}/${1 + settings.maxRecalls})`
    });
    const updated = await getTicketById(tx, target.id);
    if (!updated) throw new Error("Falha ao rechamar senha.");
    return updated;
  });
}
async function transitionTicketStatus(db, actor, input) {
  return db.withTransaction(async (tx) => {
    const target = await getTicketById(tx, input.ticketId);
    if (!target) throw new QueueRuleError("Senha n\xE3o encontrada.", 404);
    if (!canTransitionTicket(target.status, input.targetStatus)) {
      throw new QueueRuleError(
        `Transi\xE7\xE3o inv\xE1lida de ${target.status} para ${input.targetStatus}.`,
        409
      );
    }
    if (input.baseVersion !== void 0 && input.baseVersion !== null && target.version !== input.baseVersion) {
      throw new QueueRuleError("A senha foi modificada por outro usu\xE1rio antes da sincroniza\xE7\xE3o.", 409);
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let action = "UPDATED";
    if (input.targetStatus === "EM_ATENDIMENTO") {
      action = "STARTED";
      await tx.query(
        `UPDATE tickets SET status = 'EM_ATENDIMENTO', started_at = COALESCE(started_at, $2), updated_at = $2, version = version + 1 WHERE id = $1`,
        [target.id, now]
      );
    } else if (input.targetStatus === "FINALIZADO") {
      action = "FINISHED";
      await tx.query(
        `UPDATE tickets SET status = 'FINALIZADO', finished_at = $2, updated_at = $2, version = version + 1 WHERE id = $1`,
        [target.id, now]
      );
    } else if (input.targetStatus === "AUSENTE") {
      action = "ABSENT";
      await tx.query(
        `UPDATE tickets SET status = 'AUSENTE', updated_at = $2, version = version + 1 WHERE id = $1`,
        [target.id, now]
      );
    } else if (input.targetStatus === "AGUARDANDO") {
      action = "REACTIVATED";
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
    } else if (input.targetStatus === "CANCELADO") {
      action = "CANCELLED";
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
      details: input.details ?? null
    });
    const updated = await getTicketById(tx, target.id);
    if (!updated) throw new Error("Falha ao atualizar status da senha.");
    return updated;
  });
}
async function reorderWaitingTicket(db, actor, input) {
  return db.withTransaction(async (tx) => {
    const target = await getTicketById(tx, input.ticketId);
    if (!target) throw new QueueRuleError("Senha n\xE3o encontrada.", 404);
    if (target.status !== "AGUARDANDO") {
      throw new QueueRuleError("Somente senhas aguardando podem ser reordenadas.", 409);
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (input.direction === "CLEAR") {
      await tx.query(
        `UPDATE tickets SET manual_order = NULL, updated_at = $2, version = version + 1 WHERE id = $1`,
        [target.id, now]
      );
    } else {
      const settings = await getSettings(tx);
      const waitingRes = await tx.query(`${TICKET_SELECT} WHERE t.status = 'AGUARDANDO'`);
      const ranked = rankWaitingTickets(waitingRes.rows.map(mapTicketRow), settings);
      const idx = ranked.findIndex((r) => r.ticket.id === target.id);
      if (idx === -1) throw new QueueRuleError("Senha n\xE3o encontrada na fila de espera.", 404);
      const orderedIds = ranked.map((r) => r.ticket.id);
      if (input.direction === "TOP" && idx > 0) {
        orderedIds.splice(idx, 1);
        orderedIds.unshift(target.id);
      } else if (input.direction === "UP" && idx > 0) {
        [orderedIds[idx - 1], orderedIds[idx]] = [orderedIds[idx], orderedIds[idx - 1]];
      } else if (input.direction === "DOWN" && idx < orderedIds.length - 1) {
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
      action: "REORDERED",
      actor,
      details: `Reordena\xE7\xE3o manual (${input.direction})`
    });
    const updated = await getTicketById(tx, target.id);
    if (!updated) throw new Error("Falha ao reordenar senha.");
    return updated;
  });
}
async function applyMutationBatch(db, actor, mutations) {
  const results = [];
  for (const mut of mutations) {
    const dupCheck = await db.query(
      `SELECT result_status FROM processed_mutations WHERE client_mutation_id = $1`,
      [mut.clientMutationId]
    );
    if (dupCheck.rows[0]) {
      const existingTicket = await getTicketById(db, mut.entityId);
      results.push({
        clientMutationId: mut.clientMutationId,
        status: "DUPLICATE_IGNORED",
        ticket: existingTicket ?? void 0
      });
      continue;
    }
    try {
      let ticket;
      let patient;
      const p = mut.payload;
      switch (mut.action) {
        case "PATIENT_CREATE": {
          const patId = String(p.id || mut.entityId || import_node_crypto.default.randomUUID());
          const now = (/* @__PURE__ */ new Date()).toISOString();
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
              String(p.name || "Paciente"),
              p.cpf ? String(p.cpf) : null,
              p.phone ? String(p.phone) : null,
              p.birthDate ? String(p.birthDate) : null,
              p.defaultPriority || "NORMAL",
              p.defaultPriorityReason ? String(p.defaultPriorityReason) : null,
              p.notes ? String(p.notes) : null,
              now
            ]
          );
          const row = await db.query("SELECT * FROM patients WHERE id = $1", [patId]);
          if (row.rows[0]) patient = mapPatientRow(row.rows[0]);
          break;
        }
        case "TICKET_CREATE": {
          ticket = await createTicket(db, actor, {
            id: mut.entityId,
            preferredCode: p.code ? String(p.code) : void 0,
            patientId: p.patientId ? String(p.patientId) : null,
            patientName: String(p.patientName || "Paciente"),
            priorityType: p.priorityType || "NORMAL",
            priorityReason: p.priorityReason ? String(p.priorityReason) : null,
            scheduledTime: p.scheduledTime ? String(p.scheduledTime) : null,
            assignedPhysioId: p.assignedPhysioId ? String(p.assignedPhysioId) : null,
            notes: p.notes ? String(p.notes) : null
          });
          break;
        }
        case "TICKET_CALL": {
          ticket = await callTicket(db, actor, {
            physioId: String(p.physioId || actor.userId),
            roomId: String(p.roomId),
            ticketId: mut.entityId || void 0,
            baseVersion: mut.baseVersion
          });
          break;
        }
        case "TICKET_RECALL": {
          ticket = await recallTicket(db, actor, {
            ticketId: mut.entityId,
            roomId: p.roomId ? String(p.roomId) : void 0
          });
          break;
        }
        case "TICKET_START": {
          ticket = await transitionTicketStatus(db, actor, {
            ticketId: mut.entityId,
            targetStatus: "EM_ATENDIMENTO",
            baseVersion: mut.baseVersion
          });
          break;
        }
        case "TICKET_FINISH": {
          ticket = await transitionTicketStatus(db, actor, {
            ticketId: mut.entityId,
            targetStatus: "FINALIZADO",
            baseVersion: mut.baseVersion
          });
          break;
        }
        case "TICKET_ABSENT": {
          ticket = await transitionTicketStatus(db, actor, {
            ticketId: mut.entityId,
            targetStatus: "AUSENTE",
            details: p.details ? String(p.details) : "Paciente ausente ao chamado",
            baseVersion: mut.baseVersion
          });
          break;
        }
        case "TICKET_REACTIVATE": {
          ticket = await transitionTicketStatus(db, actor, {
            ticketId: mut.entityId,
            targetStatus: "AGUARDANDO",
            details: "Reativado na fila pela recep\xE7\xE3o",
            baseVersion: mut.baseVersion
          });
          break;
        }
        case "TICKET_CANCEL": {
          ticket = await transitionTicketStatus(db, actor, {
            ticketId: mut.entityId,
            targetStatus: "CANCELADO",
            details: "Cancelado pela recep\xE7\xE3o",
            baseVersion: mut.baseVersion
          });
          break;
        }
        case "TICKET_REORDER": {
          ticket = await reorderWaitingTicket(db, actor, {
            ticketId: mut.entityId,
            direction: p.direction || "TOP"
          });
          break;
        }
        default:
          throw new QueueRuleError(`A\xE7\xE3o desconhecida: ${mut.action}`, 400);
      }
      await db.query(
        `INSERT INTO processed_mutations (client_mutation_id, action, entity_id, result_status)
         VALUES ($1, $2, $3, 'APPLIED') ON CONFLICT DO NOTHING`,
        [mut.clientMutationId, mut.action, mut.entityId]
      );
      results.push({
        clientMutationId: mut.clientMutationId,
        status: "APPLIED",
        ticket,
        patient
      });
    } catch (err) {
      const currentTicket = mut.entityId ? await getTicketById(db, mut.entityId) : null;
      const status = err instanceof QueueRuleError && err.statusCode === 409 ? "CONFLICT_RESOLVED" : "REJECTED";
      const reason = err instanceof Error ? err.message : "Erro ao processar muta\xE7\xE3o offline.";
      await db.query(
        `INSERT INTO processed_mutations (client_mutation_id, action, entity_id, result_status)
         VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [mut.clientMutationId, mut.action, mut.entityId, status]
      );
      results.push({
        clientMutationId: mut.clientMutationId,
        status,
        reason,
        ticket: currentTicket ?? void 0
      });
    }
  }
  return results;
}
async function buildReportsSummary(db, fromIso, toIso2) {
  const res = await db.query(
    `${TICKET_SELECT} WHERE t.created_at >= $1 AND t.created_at <= $2 ORDER BY t.created_at ASC`,
    [fromIso, toIso2]
  );
  const tickets = res.rows.map(mapTicketRow);
  const finished = tickets.filter((t) => t.status === "FINALIZADO");
  const absent = tickets.filter((t) => t.status === "AUSENTE");
  const cancelled = tickets.filter((t) => t.status === "CANCELADO");
  const waitingNow = tickets.filter((t) => t.status === "AGUARDANDO");
  const waitDurations = tickets.filter((t) => t.calledAt || t.startedAt).map((t) => {
    const startRef = Date.parse(t.startedAt || t.calledAt || t.createdAt);
    const created = Date.parse(t.createdAt);
    return Math.max(0, (startRef - created) / 6e4);
  });
  const sessionDurations = finished.filter((t) => t.startedAt && t.finishedAt).map((t) => Math.max(0, (Date.parse(t.finishedAt) - Date.parse(t.startedAt)) / 6e4));
  const avg = (arr) => arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)) : 0;
  const activeEligible = tickets.filter((t) => t.status !== "CANCELADO");
  const absentRatePercent = activeEligible.length ? Number((absent.length / activeEligible.length * 100).toFixed(1)) : 0;
  const priorities = ["PRIORITARIO", "AGENDADO", "NORMAL"];
  const byPriority = priorities.map((pt) => {
    const group = tickets.filter((t) => t.priorityType === pt);
    const groupWaits = group.filter((t) => t.calledAt || t.startedAt).map((t) => Math.max(0, (Date.parse(t.startedAt || t.calledAt) - Date.parse(t.createdAt)) / 6e4));
    return {
      priorityType: pt,
      total: group.length,
      finished: group.filter((t) => t.status === "FINALIZADO").length,
      absent: group.filter((t) => t.status === "AUSENTE").length,
      avgWaitMinutes: avg(groupWaits)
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
    const physioDurations = physioFinished.filter((t) => t.startedAt && t.finishedAt).map((t) => Math.max(0, (Date.parse(t.finishedAt) - Date.parse(t.startedAt)) / 6e4));
    return {
      physioId: id,
      physioName: name,
      finishedCount: physioFinished.length,
      absentCount: physioAbsent.length,
      avgDurationMinutes: avg(physioDurations)
    };
  });
  const hourMap = /* @__PURE__ */ new Map();
  for (let h = 7; h <= 20; h++) {
    hourMap.set(h, { total: 0, finished: 0 });
  }
  for (const t of tickets) {
    const h = new Date(t.createdAt).getHours();
    const entry = hourMap.get(h) || { total: 0, finished: 0 };
    entry.total += 1;
    if (t.status === "FINALIZADO") entry.finished += 1;
    hourMap.set(h, entry);
  }
  const peakHours = Array.from(hourMap.entries()).sort((a, b) => a[0] - b[0]).map(([hour, counts]) => ({
    hour,
    label: `${String(hour).padStart(2, "0")}h`,
    total: counts.total,
    finished: counts.finished
  }));
  return {
    from: fromIso,
    to: toIso2,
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
    peakHours
  };
}

// src/security.ts
var import_node_crypto2 = __toESM(require("node:crypto"), 1);
var import_jsonwebtoken = __toESM(require("jsonwebtoken"), 1);
var JWT_SECRET = process.env.JWT_SECRET || "vida-ativa-dev-secret-change-in-prod";
var TOKEN_TTL = "12h";
function hashPassword(password) {
  const salt = import_node_crypto2.default.randomBytes(16).toString("hex");
  const derived = import_node_crypto2.default.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyPassword(password, storedHash) {
  const [salt, expectedHex] = storedHash.split(":");
  if (!salt || !expectedHex) return false;
  const derived = import_node_crypto2.default.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return import_node_crypto2.default.timingSafeEqual(derived, expected);
}
function signAuthToken(claims) {
  return import_jsonwebtoken.default.sign(claims, JWT_SECRET, { expiresIn: TOKEN_TTL });
}
function verifyAuthToken(token) {
  return import_jsonwebtoken.default.verify(token, JWT_SECRET);
}
function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Token de autentica\xE7\xE3o n\xE3o fornecido." });
    return;
  }
  const token = header.slice("Bearer ".length).trim();
  try {
    req.auth = verifyAuthToken(token);
    next();
  } catch {
    res.status(401).json({ error: "Sess\xE3o inv\xE1lida ou expirada." });
  }
}
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.auth) {
      res.status(401).json({ error: "N\xE3o autenticado." });
      return;
    }
    if (!roles.includes(req.auth.role)) {
      res.status(403).json({ error: "Permiss\xE3o insuficiente para esta a\xE7\xE3o." });
      return;
    }
    next();
  };
}

// src/app.ts
function actorFromReq(req) {
  if (!req.auth) throw new Error("Usu\xE1rio n\xE3o autenticado");
  return {
    userId: req.auth.sub,
    name: req.auth.name,
    role: req.auth.role
  };
}
function createAppServer(db) {
  const app = (0, import_express.default)();
  const corsOrigin = process.env.CORS_ORIGIN;
  app.use(
    (0, import_cors.default)({
      origin: corsOrigin ? corsOrigin.split(",").map((s) => s.trim()) : true,
      credentials: true
    })
  );
  app.use(import_express.default.json({ limit: "2mb" }));
  const server = import_node_http.default.createServer(app);
  const wss = process.env.VERCEL ? null : new import_ws.WebSocketServer({ server, path: "/ws" });
  function broadcast(msg) {
    if (!wss) return;
    const data = JSON.stringify(msg);
    for (const client of wss.clients) {
      if (client.readyState === import_ws.WebSocket.OPEN) {
        client.send(data);
      }
    }
  }
  async function broadcastSnapshot(calledEvent) {
    const snapshot = await getSnapshot(db);
    if (calledEvent) {
      broadcast({ type: "ticket:called", payload: calledEvent });
    }
    broadcast({ type: "queue:updated", payload: snapshot });
    return snapshot;
  }
  wss?.on("connection", async (ws) => {
    try {
      const snapshot = await getSnapshot(db);
      ws.send(JSON.stringify({ type: "snapshot", payload: snapshot }));
    } catch {
    }
    ws.on("message", (raw) => {
      try {
        const parsed = JSON.parse(String(raw));
        if (parsed.type === "ping") {
          ws.send(JSON.stringify({ type: "pong", payload: { serverTime: (/* @__PURE__ */ new Date()).toISOString() } }));
        }
      } catch {
      }
    });
  });
  app.get("/api/health", async (_req, res) => {
    try {
      await db.query("SELECT 1");
      res.json({
        ok: true,
        dialect: db.dialect,
        dbConnected: true,
        serverTime: (/* @__PURE__ */ new Date()).toISOString()
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        dialect: db.dialect,
        dbConnected: false,
        error: err instanceof Error ? err.message : "Database connection error"
      });
    }
  });
  const loginSchema = import_zod.z.object({
    email: import_zod.z.string().email(),
    password: import_zod.z.string().min(1)
  });
  app.post("/api/auth/login", async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "E-mail e senha s\xE3o obrigat\xF3rios." });
      return;
    }
    const userRes = await db.query("SELECT * FROM users WHERE LOWER(email) = LOWER($1)", [parsed.data.email]);
    const row = userRes.rows[0];
    if (!row || !row.active || !verifyPassword(parsed.data.password, String(row.password_hash))) {
      res.status(401).json({ error: "Credenciais inv\xE1lidas ou usu\xE1rio inativo." });
      return;
    }
    const user = mapUserRow(row);
    const token = signAuthToken({
      sub: user.id,
      name: user.name,
      email: user.email,
      role: user.role
    });
    res.json({ token, user });
  });
  app.get("/api/auth/me", requireAuth, async (req, res) => {
    const userRes = await db.query("SELECT * FROM users WHERE id = $1", [req.auth.sub]);
    if (!userRes.rows[0]) {
      res.status(404).json({ error: "Usu\xE1rio n\xE3o encontrado." });
      return;
    }
    res.json({ user: mapUserRow(userRes.rows[0]) });
  });
  app.get("/api/tv/snapshot", async (_req, res) => {
    const snapshot = await getSnapshot(db);
    res.json(snapshot);
  });
  app.get("/api/queue/snapshot", requireAuth, async (_req, res) => {
    const snapshot = await getSnapshot(db);
    res.json(snapshot);
  });
  app.get("/api/patients", requireAuth, requireRole("ADMIN", "RECEPCAO", "FISIOTERAPEUTA"), async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    if (!q) {
      const list2 = await db.query("SELECT * FROM patients ORDER BY updated_at DESC LIMIT 50");
      res.json({ patients: list2.rows.map(mapPatientRow) });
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
  const patientSchema = import_zod.z.object({
    id: import_zod.z.string().optional(),
    name: import_zod.z.string().min(2),
    cpf: import_zod.z.string().nullable().optional(),
    phone: import_zod.z.string().nullable().optional(),
    birthDate: import_zod.z.string().nullable().optional(),
    defaultPriority: import_zod.z.enum(["PRIORITARIO", "AGENDADO", "NORMAL"]).default("NORMAL"),
    defaultPriorityReason: import_zod.z.enum(["IDOSO", "GESTANTE", "PCD", "LACTANTE", "CRIANCA_COLO", "AGENDADO", "OUTRO"]).nullable().optional(),
    notes: import_zod.z.string().nullable().optional()
  });
  app.post("/api/patients", requireAuth, requireRole("ADMIN", "RECEPCAO"), async (req, res) => {
    const parsed = patientSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dados inv\xE1lidos para paciente.", details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const id = d.id || import_node_crypto3.default.randomUUID();
    const now = (/* @__PURE__ */ new Date()).toISOString();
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
        now
      ]
    );
    const saved = await db.query("SELECT * FROM patients WHERE id = $1", [id]);
    res.status(201).json({ patient: mapPatientRow(saved.rows[0]) });
  });
  app.patch("/api/patients/:id", requireAuth, requireRole("ADMIN", "RECEPCAO"), async (req, res) => {
    const parsed = patientSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dados inv\xE1lidos para atualiza\xE7\xE3o de paciente.", details: parsed.error.flatten() });
      return;
    }
    const existing = await db.query("SELECT * FROM patients WHERE id = $1", [String(req.params.id)]);
    if (!existing.rows[0]) {
      res.status(404).json({ error: "Paciente n\xE3o encontrado." });
      return;
    }
    const cur = existing.rows[0];
    const d = parsed.data;
    const now = (/* @__PURE__ */ new Date()).toISOString();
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
        d.cpf !== void 0 ? d.cpf : cur.cpf,
        d.phone !== void 0 ? d.phone : cur.phone,
        d.birthDate !== void 0 ? d.birthDate : cur.birth_date,
        d.defaultPriority ?? cur.default_priority,
        d.defaultPriorityReason !== void 0 ? d.defaultPriorityReason : cur.default_priority_reason,
        d.notes !== void 0 ? d.notes : cur.notes,
        now
      ]
    );
    const updated = await db.query("SELECT * FROM patients WHERE id = $1", [String(req.params.id)]);
    res.json({ patient: mapPatientRow(updated.rows[0]) });
  });
  app.get("/api/tickets", requireAuth, async (req, res) => {
    const status = typeof req.query.status === "string" && req.query.status ? req.query.status : null;
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    const params = [];
    let whereClause = "";
    if (status) {
      params.push(status);
      whereClause = "WHERE t.status = $1";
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
  const createTicketSchema = import_zod.z.object({
    id: import_zod.z.string().optional(),
    patientId: import_zod.z.string().nullable().optional(),
    patientName: import_zod.z.string().min(2),
    priorityType: import_zod.z.enum(["PRIORITARIO", "AGENDADO", "NORMAL"]).default("NORMAL"),
    priorityReason: import_zod.z.enum(["IDOSO", "GESTANTE", "PCD", "LACTANTE", "CRIANCA_COLO", "AGENDADO", "OUTRO"]).nullable().optional(),
    scheduledTime: import_zod.z.string().nullable().optional(),
    assignedPhysioId: import_zod.z.string().nullable().optional(),
    notes: import_zod.z.string().nullable().optional()
  });
  app.post("/api/tickets", requireAuth, requireRole("ADMIN", "RECEPCAO"), async (req, res) => {
    const parsed = createTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dados inv\xE1lidos para emiss\xE3o de senha.", details: parsed.error.flatten() });
      return;
    }
    const ticket = await createTicket(db, actorFromReq(req), parsed.data);
    const snapshot = await broadcastSnapshot();
    res.status(201).json({ ticket, snapshot });
  });
  const callNextSchema = import_zod.z.object({
    roomId: import_zod.z.string().min(1),
    physioId: import_zod.z.string().optional(),
    ticketId: import_zod.z.string().optional()
  });
  app.post("/api/tickets/call-next", requireAuth, requireRole("ADMIN", "FISIOTERAPEUTA"), async (req, res) => {
    const parsed = callNextSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Sala \xE9 obrigat\xF3ria para chamar paciente." });
      return;
    }
    const actor = actorFromReq(req);
    const physioId = req.auth.role === "ADMIN" && parsed.data.physioId ? parsed.data.physioId : actor.userId;
    const ticket = await callTicket(db, actor, {
      physioId,
      roomId: parsed.data.roomId,
      ticketId: parsed.data.ticketId
    });
    const snapshot = await broadcastSnapshot({ ticket, isRecall: false });
    res.json({ ticket, snapshot });
  });
  app.post("/api/tickets/:id/recall", requireAuth, requireRole("ADMIN", "FISIOTERAPEUTA"), async (req, res) => {
    const roomId = typeof req.body?.roomId === "string" ? req.body.roomId : void 0;
    const ticket = await recallTicket(db, actorFromReq(req), { ticketId: String(req.params.id), roomId });
    const snapshot = await broadcastSnapshot({ ticket, isRecall: true });
    res.json({ ticket, snapshot });
  });
  app.post("/api/tickets/:id/start", requireAuth, requireRole("ADMIN", "FISIOTERAPEUTA"), async (req, res) => {
    const ticket = await transitionTicketStatus(db, actorFromReq(req), {
      ticketId: String(req.params.id),
      targetStatus: "EM_ATENDIMENTO"
    });
    const snapshot = await broadcastSnapshot();
    res.json({ ticket, snapshot });
  });
  app.post("/api/tickets/:id/finish", requireAuth, requireRole("ADMIN", "FISIOTERAPEUTA"), async (req, res) => {
    const ticket = await transitionTicketStatus(db, actorFromReq(req), {
      ticketId: String(req.params.id),
      targetStatus: "FINALIZADO"
    });
    const snapshot = await broadcastSnapshot();
    res.json({ ticket, snapshot });
  });
  app.post("/api/tickets/:id/absent", requireAuth, requireRole("ADMIN", "FISIOTERAPEUTA", "RECEPCAO"), async (req, res) => {
    const details = typeof req.body?.details === "string" ? req.body.details : "Paciente ausente ao chamado";
    const ticket = await transitionTicketStatus(db, actorFromReq(req), {
      ticketId: String(req.params.id),
      targetStatus: "AUSENTE",
      details
    });
    const snapshot = await broadcastSnapshot();
    res.json({ ticket, snapshot });
  });
  app.post("/api/tickets/:id/reactivate", requireAuth, requireRole("ADMIN", "RECEPCAO"), async (req, res) => {
    const ticket = await transitionTicketStatus(db, actorFromReq(req), {
      ticketId: String(req.params.id),
      targetStatus: "AGUARDANDO",
      details: "Reativado na fila pela recep\xE7\xE3o"
    });
    const snapshot = await broadcastSnapshot();
    res.json({ ticket, snapshot });
  });
  app.post("/api/tickets/:id/cancel", requireAuth, requireRole("ADMIN", "RECEPCAO"), async (req, res) => {
    const ticket = await transitionTicketStatus(db, actorFromReq(req), {
      ticketId: String(req.params.id),
      targetStatus: "CANCELADO",
      details: "Cancelado pela recep\xE7\xE3o"
    });
    const snapshot = await broadcastSnapshot();
    res.json({ ticket, snapshot });
  });
  app.post("/api/tickets/:id/reorder", requireAuth, requireRole("ADMIN", "RECEPCAO"), async (req, res) => {
    const directionSchema = import_zod.z.object({ direction: import_zod.z.enum(["UP", "DOWN", "TOP", "CLEAR"]) });
    const parsed = directionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dire\xE7\xE3o de reordena\xE7\xE3o inv\xE1lida." });
      return;
    }
    const ticket = await reorderWaitingTicket(db, actorFromReq(req), {
      ticketId: String(req.params.id),
      direction: parsed.data.direction
    });
    const snapshot = await broadcastSnapshot();
    res.json({ ticket, snapshot });
  });
  const syncBatchSchema = import_zod.z.object({
    mutations: import_zod.z.array(
      import_zod.z.object({
        clientMutationId: import_zod.z.string().min(1),
        action: import_zod.z.enum([
          "TICKET_CREATE",
          "TICKET_CALL",
          "TICKET_RECALL",
          "TICKET_START",
          "TICKET_FINISH",
          "TICKET_ABSENT",
          "TICKET_REACTIVATE",
          "TICKET_REORDER",
          "TICKET_CANCEL",
          "PATIENT_CREATE"
        ]),
        entityId: import_zod.z.string(),
        baseVersion: import_zod.z.number().nullable(),
        payload: import_zod.z.record(import_zod.z.unknown()),
        clientTimestamp: import_zod.z.string()
      })
    )
  });
  app.post("/api/sync/batch", requireAuth, requireRole("ADMIN", "RECEPCAO", "FISIOTERAPEUTA"), async (req, res) => {
    const parsed = syncBatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Formato de lote de sincroniza\xE7\xE3o inv\xE1lido." });
      return;
    }
    const results = await applyMutationBatch(db, actorFromReq(req), parsed.data.mutations);
    const lastCallResult = [...results].reverse().find((r) => r.status === "APPLIED" && r.ticket && r.ticket.status === "CHAMANDO");
    const snapshot = await broadcastSnapshot(
      lastCallResult?.ticket ? { ticket: lastCallResult.ticket, isRecall: lastCallResult.ticket.callCount > 1 } : void 0
    );
    res.json({ results, snapshot });
  });
  app.get("/api/reports/summary", requireAuth, requireRole("ADMIN"), async (req, res) => {
    const now = /* @__PURE__ */ new Date();
    const defaultFrom = new Date(now);
    defaultFrom.setHours(0, 0, 0, 0);
    const fromIso = typeof req.query.from === "string" && req.query.from ? req.query.from : defaultFrom.toISOString();
    const toIso2 = typeof req.query.to === "string" && req.query.to ? req.query.to : now.toISOString();
    const summary = await buildReportsSummary(db, fromIso, toIso2);
    res.json(summary);
  });
  app.get("/api/reports/export.csv", requireAuth, requireRole("ADMIN"), async (req, res) => {
    const now = /* @__PURE__ */ new Date();
    const defaultFrom = new Date(now);
    defaultFrom.setHours(0, 0, 0, 0);
    const fromIso = typeof req.query.from === "string" && req.query.from ? req.query.from : defaultFrom.toISOString();
    const toIso2 = typeof req.query.to === "string" && req.query.to ? req.query.to : now.toISOString();
    const ticketsRes = await db.query(
      `SELECT t.*, r.name AS room_name, cp.name AS physio_name
       FROM tickets t
       LEFT JOIN rooms r ON r.id = t.room_id
       LEFT JOIN users cp ON cp.id = t.called_by_physio_id
       WHERE t.created_at >= $1 AND t.created_at <= $2
       ORDER BY t.created_at ASC`,
      [fromIso, toIso2]
    );
    const escapeCsv = (v) => `"${String(v ?? "").replaceAll('"', '""')}"`;
    const header = ["Senha", "Paciente", "Prioridade", "Status", "Sala", "Fisioterapeuta", "Chamadas", "CriadoEm", "ChamadoEm", "IniciadoEm", "FinalizadoEm"];
    const lines = [header.join(";")];
    for (const r of ticketsRes.rows) {
      lines.push(
        [
          r.code,
          r.patient_name,
          r.priority_type,
          r.status,
          r.room_name ?? "",
          r.physio_name ?? "",
          r.call_count,
          r.created_at,
          r.called_at ?? "",
          r.started_at ?? "",
          r.finished_at ?? ""
        ].map(escapeCsv).join(";")
      );
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="relatorio-vida-ativa.csv"');
    res.send("\uFEFF" + lines.join("\n"));
  });
  app.get("/api/admin/users", requireAuth, requireRole("ADMIN"), async (_req, res) => {
    const usersRes = await db.query("SELECT * FROM users ORDER BY created_at ASC");
    res.json({ users: usersRes.rows.map(mapUserRow) });
  });
  app.post("/api/admin/users", requireAuth, requireRole("ADMIN"), async (req, res) => {
    const schema = import_zod.z.object({
      name: import_zod.z.string().min(2),
      email: import_zod.z.string().email(),
      password: import_zod.z.string().min(4),
      role: import_zod.z.enum(["ADMIN", "RECEPCAO", "FISIOTERAPEUTA", "TV"]),
      specialty: import_zod.z.string().nullable().optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dados de usu\xE1rio inv\xE1lidos." });
      return;
    }
    const id = import_node_crypto3.default.randomUUID();
    const d = parsed.data;
    await db.query(
      `INSERT INTO users (id, name, email, password_hash, role, specialty, active)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
      [id, d.name.trim(), d.email.trim().toLowerCase(), hashPassword(d.password), d.role, d.specialty ?? null]
    );
    const created = await db.query("SELECT * FROM users WHERE id = $1", [id]);
    await broadcastSnapshot();
    res.status(201).json({ user: mapUserRow(created.rows[0]) });
  });
  app.patch("/api/admin/users/:id", requireAuth, requireRole("ADMIN"), async (req, res) => {
    const schema = import_zod.z.object({
      name: import_zod.z.string().min(2).optional(),
      role: import_zod.z.enum(["ADMIN", "RECEPCAO", "FISIOTERAPEUTA", "TV"]).optional(),
      specialty: import_zod.z.string().nullable().optional(),
      active: import_zod.z.boolean().optional(),
      password: import_zod.z.string().min(4).optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dados inv\xE1lidos para atualiza\xE7\xE3o." });
      return;
    }
    const existing = await db.query("SELECT * FROM users WHERE id = $1", [req.params.id]);
    if (!existing.rows[0]) {
      res.status(404).json({ error: "Usu\xE1rio n\xE3o encontrado." });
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
        d.specialty !== void 0 ? d.specialty : current.specialty,
        d.active !== void 0 ? d.active : current.active,
        d.password ? hashPassword(d.password) : current.password_hash
      ]
    );
    const updated = await db.query("SELECT * FROM users WHERE id = $1", [req.params.id]);
    await broadcastSnapshot();
    res.json({ user: mapUserRow(updated.rows[0]) });
  });
  app.get("/api/admin/rooms", requireAuth, requireRole("ADMIN"), async (_req, res) => {
    const roomsRes = await db.query("SELECT * FROM rooms ORDER BY code ASC");
    res.json({ rooms: roomsRes.rows.map(mapRoomRow) });
  });
  app.post("/api/admin/rooms", requireAuth, requireRole("ADMIN"), async (req, res) => {
    const schema = import_zod.z.object({
      name: import_zod.z.string().min(2),
      code: import_zod.z.string().min(2),
      description: import_zod.z.string().nullable().optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dados inv\xE1lidos para sala." });
      return;
    }
    const id = import_node_crypto3.default.randomUUID();
    await db.query(
      `INSERT INTO rooms (id, name, code, description, active) VALUES ($1, $2, $3, $4, TRUE)`,
      [id, parsed.data.name.trim(), parsed.data.code.trim().toUpperCase(), parsed.data.description ?? null]
    );
    const created = await db.query("SELECT * FROM rooms WHERE id = $1", [id]);
    await broadcastSnapshot();
    res.status(201).json({ room: mapRoomRow(created.rows[0]) });
  });
  app.patch("/api/admin/rooms/:id", requireAuth, requireRole("ADMIN"), async (req, res) => {
    const schema = import_zod.z.object({
      name: import_zod.z.string().min(2).optional(),
      code: import_zod.z.string().min(2).optional(),
      description: import_zod.z.string().nullable().optional(),
      active: import_zod.z.boolean().optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dados inv\xE1lidos." });
      return;
    }
    const existing = await db.query("SELECT * FROM rooms WHERE id = $1", [req.params.id]);
    if (!existing.rows[0]) {
      res.status(404).json({ error: "Sala n\xE3o encontrada." });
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
        d.description !== void 0 ? d.description : cur.description,
        d.active !== void 0 ? d.active : cur.active
      ]
    );
    const updated = await db.query("SELECT * FROM rooms WHERE id = $1", [req.params.id]);
    await broadcastSnapshot();
    res.json({ room: mapRoomRow(updated.rows[0]) });
  });
  app.get("/api/admin/settings", requireAuth, requireRole("ADMIN"), async (_req, res) => {
    const settings = await getSettings(db);
    res.json({ settings });
  });
  app.patch("/api/admin/settings", requireAuth, requireRole("ADMIN"), async (req, res) => {
    const schema = import_zod.z.object({
      clinicName: import_zod.z.string().min(2).optional(),
      maxRecalls: import_zod.z.number().int().min(0).max(5).optional(),
      priorityQuotaBeforeNormal: import_zod.z.number().int().min(1).max(10).optional(),
      normalAgingMinutes: import_zod.z.number().int().min(5).max(180).optional(),
      scheduledGraceMinutes: import_zod.z.number().int().min(0).max(60).optional(),
      tvSoundEnabled: import_zod.z.boolean().optional(),
      tvVoiceEnabled: import_zod.z.boolean().optional(),
      tvShowPatientName: import_zod.z.boolean().optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Par\xE2metros de configura\xE7\xE3o inv\xE1lidos." });
      return;
    }
    const cur = await getSettings(db);
    const d = parsed.data;
    const now = (/* @__PURE__ */ new Date()).toISOString();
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
        now
      ]
    );
    const updated = await getSettings(db);
    broadcast({ type: "settings:updated", payload: updated });
    await broadcastSnapshot();
    res.json({ settings: updated });
  });
  app.get("/api/admin/events", requireAuth, requireRole("ADMIN"), async (_req, res) => {
    const eventsRes = await db.query("SELECT * FROM ticket_events ORDER BY created_at DESC LIMIT 100");
    res.json({ events: eventsRes.rows.map(mapEventRow) });
  });
  app.get("/api/admin/backup", requireAuth, requireRole("ADMIN"), async (_req, res) => {
    const [usersRes, roomsRes, patientsRes, settings, ticketsRes, eventsRes] = await Promise.all([
      db.query("SELECT id, name, email, role, specialty, active, created_at FROM users ORDER BY created_at ASC"),
      db.query("SELECT * FROM rooms ORDER BY code ASC"),
      db.query("SELECT * FROM patients ORDER BY created_at ASC"),
      getSettings(db),
      db.query("SELECT * FROM tickets ORDER BY created_at ASC"),
      db.query("SELECT * FROM ticket_events ORDER BY created_at ASC")
    ]);
    const backup = {
      exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
      version: 1,
      settings,
      users: usersRes.rows.map(mapUserRow),
      rooms: roomsRes.rows.map(mapRoomRow),
      patients: patientsRes.rows.map(mapPatientRow),
      tickets: ticketsRes.rows,
      events: eventsRes.rows.map(mapEventRow)
    };
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="backup-vida-ativa-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.json"`);
    res.send(JSON.stringify(backup, null, 2));
  });
  const webDistDir = import_node_path.default.resolve(process.cwd(), "../web/dist");
  if (import_node_fs.default.existsSync(webDistDir)) {
    app.use(import_express.default.static(webDistDir));
    app.get(/^(?!\/api|\/ws).*/, (_req, res) => {
      res.sendFile(import_node_path.default.join(webDistDir, "index.html"));
    });
  }
  app.use((err, _req, res, _next) => {
    if (err instanceof QueueRuleError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    const message = err instanceof Error ? err.message : "Erro interno do servidor.";
    console.error("[API Error]", err);
    res.status(500).json({ error: message });
  });
  return { app, server, wss };
}

// src/db.ts
var import_node_crypto4 = __toESM(require("node:crypto"), 1);
var import_node_fs2 = __toESM(require("node:fs"), 1);
var import_node_path2 = __toESM(require("node:path"), 1);
var import_pg = __toESM(require("pg"), 1);
async function createDatabase(options) {
  const databaseUrl = options?.databaseUrl ?? process.env.DATABASE_URL ?? process.env.DIRECT_URL;
  if (databaseUrl && !options?.inMemory) {
    const parsedUrl = new URL(databaseUrl);
    parsedUrl.searchParams.delete("pgbouncer");
    const isLocalHost = parsedUrl.hostname === "localhost" || parsedUrl.hostname === "127.0.0.1" || parsedUrl.hostname === "::1";
    const pool = new import_pg.default.Pool({
      connectionString: parsedUrl.toString(),
      ssl: isLocalHost ? void 0 : { rejectUnauthorized: false },
      max: process.env.VERCEL ? 3 : 10,
      idleTimeoutMillis: 1e4,
      connectionTimeoutMillis: 1e4
    });
    await pool.query("SELECT 1");
    const db2 = {
      dialect: "postgres",
      async query(sql, params = []) {
        const res = await pool.query(sql, params);
        return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
      },
      async withTransaction(fn) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const tx = {
            async query(sql, params = []) {
              const res = await client.query(sql, params);
              return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
            }
          };
          const out = await fn(tx);
          await client.query("COMMIT");
          return out;
        } catch (err) {
          await client.query("ROLLBACK");
          throw err;
        } finally {
          client.release();
        }
      },
      async close() {
        await pool.end();
      }
    };
    const tableCheck = await db2.query(
      "SELECT to_regclass('public.users') AS tbl"
    );
    if (!tableCheck.rows[0]?.tbl) {
      await runMigrations(db2);
    }
    await seedInitialData(db2);
    return db2;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  let pglite;
  if (options?.inMemory) {
    pglite = new PGlite();
  } else {
    const defaultDir = process.env.VERCEL ? "/tmp/.pglite-data" : ".pglite-data";
    const dir = import_node_path2.default.resolve(options?.pgliteDir ?? process.env.PGLITE_DATA_DIR ?? defaultDir);
    import_node_fs2.default.mkdirSync(dir, { recursive: true });
    pglite = new PGlite(dir);
  }
  await pglite.waitReady;
  const db = {
    dialect: "pglite",
    async query(sql, params = []) {
      const res = await pglite.query(sql, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    async withTransaction(fn) {
      return pglite.transaction(async (txClient) => {
        const tx = {
          async query(sql, params = []) {
            const res = await txClient.query(sql, params);
            return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
          }
        };
        return fn(tx);
      });
    },
    async close() {
      await pglite.close();
    }
  };
  await runMigrations(db);
  await seedInitialData(db);
  return db;
}
var SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'RECEPCAO', 'FISIOTERAPEUTA', 'TV')),
  specialty TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  description TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS patients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cpf TEXT,
  phone TEXT,
  birth_date TEXT,
  default_priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (default_priority IN ('PRIORITARIO', 'AGENDADO', 'NORMAL')),
  default_priority_reason TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS queue_settings (
  id TEXT PRIMARY KEY,
  clinic_name TEXT NOT NULL DEFAULT 'Cl\xEDnica Vida Ativa',
  max_recalls INTEGER NOT NULL DEFAULT 2,
  priority_quota_before_normal INTEGER NOT NULL DEFAULT 2,
  normal_aging_minutes INTEGER NOT NULL DEFAULT 30,
  scheduled_grace_minutes INTEGER NOT NULL DEFAULT 15,
  tv_sound_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  tv_voice_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  tv_show_patient_name BOOLEAN NOT NULL DEFAULT TRUE,
  consecutive_priority_calls INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  patient_id TEXT REFERENCES patients(id) ON DELETE SET NULL,
  patient_name TEXT NOT NULL,
  priority_type TEXT NOT NULL CHECK (priority_type IN ('PRIORITARIO', 'AGENDADO', 'NORMAL')),
  priority_reason TEXT,
  scheduled_time TIMESTAMPTZ,
  assigned_physio_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL,
  called_by_physio_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('AGUARDANDO', 'CHAMANDO', 'EM_ATENDIMENTO', 'FINALIZADO', 'AUSENTE', 'CANCELADO')),
  call_count INTEGER NOT NULL DEFAULT 0,
  manual_order INTEGER,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  called_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_created_at ON tickets(created_at);

CREATE TABLE IF NOT EXISTS ticket_events (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  ticket_code TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_user_id TEXT,
  actor_name TEXT,
  room_id TEXT,
  room_name TEXT,
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ticket_events_created_at ON ticket_events(created_at DESC);

CREATE TABLE IF NOT EXISTS processed_mutations (
  client_mutation_id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  result_status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS daily_counters (
  counter_key TEXT PRIMARY KEY,
  seq INTEGER NOT NULL DEFAULT 0
);
`;
async function runMigrations(db) {
  const statements = SCHEMA_SQL.split(";").map((s) => s.trim()).filter(Boolean);
  for (const stmt of statements) {
    await db.query(stmt);
  }
}
async function seedInitialData(db) {
  const existingUsers = await db.query("SELECT COUNT(*) as count FROM users");
  if (Number(existingUsers.rows[0]?.count ?? 0) > 0) {
    return;
  }
  await db.withTransaction(async (tx) => {
    await tx.query(
      `INSERT INTO queue_settings (
        id, clinic_name, max_recalls, priority_quota_before_normal,
        normal_aging_minutes, scheduled_grace_minutes,
        tv_sound_enabled, tv_voice_enabled, tv_show_patient_name, consecutive_priority_calls
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (id) DO NOTHING`,
      ["default", "Cl\xEDnica Vida Ativa", 2, 2, 30, 15, true, true, true, 0]
    );
    const demoUsers = [
      {
        id: "usr-admin",
        name: "Coordena\xE7\xE3o Vida Ativa",
        email: "admin@vidaativa.com",
        password: "admin123",
        role: "ADMIN",
        specialty: "Gest\xE3o Cl\xEDnica"
      },
      {
        id: "usr-recepcao",
        name: "Juliana Recep\xE7\xE3o",
        email: "recepcao@vidaativa.com",
        password: "recepcao123",
        role: "RECEPCAO",
        specialty: null
      },
      {
        id: "usr-fisio-1",
        name: "Dr. Rafael Mendes",
        email: "rafael@vidaativa.com",
        password: "fisio123",
        role: "FISIOTERAPEUTA",
        specialty: "Ortopedia e Traumatologia"
      },
      {
        id: "usr-fisio-2",
        name: "Dra. Camila Souza",
        email: "camila@vidaativa.com",
        password: "fisio123",
        role: "FISIOTERAPEUTA",
        specialty: "Pilates Cl\xEDnico e Postural"
      },
      {
        id: "usr-tv",
        name: "Painel TV Recep\xE7\xE3o",
        email: "tv@vidaativa.com",
        password: "tv123",
        role: "TV",
        specialty: null
      }
    ];
    for (const u of demoUsers) {
      await tx.query(
        `INSERT INTO users (id, name, email, password_hash, role, specialty, active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
        [u.id, u.name, u.email, hashPassword(u.password), u.role, u.specialty]
      );
    }
    const demoRooms = [
      { id: "room-1", name: "Sala 01 - Ortopedia", code: "SALA 01", description: "Avalia\xE7\xE3o e cinesioterapia" },
      { id: "room-2", name: "Sala 02 - Eletroterapia", code: "SALA 02", description: "Ultrassom, TENS e laser" },
      { id: "room-3", name: "Box 03 - Reabilita\xE7\xE3o", code: "BOX 03", description: "Mobilidade e fortalecimento" },
      { id: "room-4", name: "Est\xFAdio Pilates", code: "PILATES", description: "Reabilita\xE7\xE3o postural" }
    ];
    for (const r of demoRooms) {
      await tx.query(
        `INSERT INTO rooms (id, name, code, description, active) VALUES ($1, $2, $3, $4, TRUE)`,
        [r.id, r.name, r.code, r.description]
      );
    }
    const demoPatients = [
      {
        id: "pat-1",
        name: "Dona Helena Ferreira",
        cpf: "123.456.789-00",
        phone: "(11) 98765-4321",
        birthDate: "1952-04-12",
        defaultPriority: "PRIORITARIO",
        defaultPriorityReason: "IDOSO",
        notes: "P\xF3s-operat\xF3rio de joelho direito"
      },
      {
        id: "pat-2",
        name: "Marcos Vinicius Lima",
        cpf: "234.567.890-11",
        phone: "(11) 99123-4567",
        birthDate: "1988-09-23",
        defaultPriority: "NORMAL",
        defaultPriorityReason: null,
        notes: "Lombalgia cr\xF4nica"
      },
      {
        id: "pat-3",
        name: "Beatriz Almeida Costa",
        cpf: "345.678.901-22",
        phone: "(11) 97654-3210",
        birthDate: "1993-01-17",
        defaultPriority: "AGENDADO",
        defaultPriorityReason: "AGENDADO",
        notes: "Sess\xE3o de Pilates Cl\xEDnico"
      }
    ];
    for (const p of demoPatients) {
      await tx.query(
        `INSERT INTO patients (id, name, cpf, phone, birth_date, default_priority, default_priority_reason, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [p.id, p.name, p.cpf, p.phone, p.birthDate, p.defaultPriority, p.defaultPriorityReason, p.notes]
      );
    }
    const now = /* @__PURE__ */ new Date();
    const t1Created = new Date(now.getTime() - 18 * 6e4).toISOString();
    const t2Created = new Date(now.getTime() - 12 * 6e4).toISOString();
    const t3Created = new Date(now.getTime() - 5 * 6e4).toISOString();
    const t3Sched = new Date(now.getTime() + 5 * 6e4).toISOString();
    await tx.query(
      `INSERT INTO tickets (id, code, patient_id, patient_name, priority_type, priority_reason, scheduled_time, assigned_physio_id, status, call_count, version, created_at, updated_at)
       VALUES
       ($1, 'N-001', 'pat-2', 'Marcos Vinicius Lima', 'NORMAL', NULL, NULL, NULL, 'AGUARDANDO', 0, 1, $2, $2),
       ($3, 'P-001', 'pat-1', 'Dona Helena Ferreira', 'PRIORITARIO', 'IDOSO', NULL, NULL, 'AGUARDANDO', 0, 1, $4, $4),
       ($5, 'A-001', 'pat-3', 'Beatriz Almeida Costa', 'AGENDADO', 'AGENDADO', $6, 'usr-fisio-2', 'AGUARDANDO', 0, 1, $7, $7)`,
      ["tkt-seed-1", t1Created, "tkt-seed-2", t2Created, "tkt-seed-3", t3Sched, t3Created]
    );
    const todayKey = now.toISOString().slice(0, 10);
    await tx.query(
      `INSERT INTO daily_counters (counter_key, seq) VALUES ($1, 1), ($2, 1), ($3, 1)`,
      [`${todayKey}:NORMAL`, `${todayKey}:PRIORITARIO`, `${todayKey}:AGENDADO`]
    );
    await tx.query(
      `INSERT INTO ticket_events (id, ticket_id, ticket_code, action, actor_user_id, actor_name, details, created_at)
       VALUES ($1, 'tkt-seed-1', 'N-001', 'CREATED', 'usr-recepcao', 'Juliana Recep\xE7\xE3o', 'Senha inicial de demonstra\xE7\xE3o', $2)`,
      [import_node_crypto4.default.randomUUID(), t1Created]
    );
  });
}

// src/vercel.ts
var cachedApp = null;
var cachedDbPromise = null;
async function getHandler() {
  if (!cachedApp) {
    if (!cachedDbPromise) {
      cachedDbPromise = createDatabase().catch((err) => {
        cachedDbPromise = null;
        throw err;
      });
    }
    const db = await cachedDbPromise;
    cachedApp = createAppServer(db).app;
  }
  return cachedApp;
}
async function handler(req, res) {
  try {
    if (req.url && req.url.includes("__path=")) {
      const urlObj = new URL(req.url, "http://localhost");
      const subPath = urlObj.searchParams.get("__path") || "";
      urlObj.searchParams.delete("__path");
      const qs = urlObj.searchParams.toString();
      const normalized = subPath.replace(/^\/+/, "");
      req.url = `/api${normalized ? `/${normalized}` : ""}${qs ? `?${qs}` : ""}`;
    }
    const app = await getHandler();
    return app(req, res);
  } catch (err) {
    console.error("[Vercel API Error]", err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : "Erro interno ao inicializar a API."
        })
      );
    }
  }
}
if(module.exports&&typeof module.exports.default==='function'){var fn=module.exports.default;fn.default=fn;module.exports=fn;}
