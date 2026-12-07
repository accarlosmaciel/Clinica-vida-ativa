import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_QUEUE_SETTINGS,
  canRecallTicket,
  canTransitionTicket,
  nextConsecutivePriorityCount,
  rankWaitingTickets,
  selectNextTicketForPhysio,
} from './queueEngine.js';
import type { Ticket } from './types.js';

function makeTicket(overrides: Partial<Ticket>): Ticket {
  return {
    id: 't-1',
    code: 'N-001',
    patientId: null,
    patientName: 'Paciente Teste',
    priorityType: 'NORMAL',
    priorityReason: null,
    scheduledTime: null,
    assignedPhysioId: null,
    roomId: null,
    calledByPhysioId: null,
    status: 'AGUARDANDO',
    callCount: 0,
    manualOrder: null,
    notes: null,
    version: 1,
    createdAt: '2026-12-06T10:00:00.000Z',
    calledAt: null,
    startedAt: null,
    finishedAt: null,
    updatedAt: '2026-12-06T10:00:00.000Z',
    ...overrides,
  };
}

test('ranks PRIORITARIO > due AGENDADO > NORMAL by arrival time', () => {
  const now = Date.parse('2026-12-06T10:20:00.000Z');
  const tickets: Ticket[] = [
    makeTicket({ id: 'n1', code: 'N-001', priorityType: 'NORMAL', createdAt: '2026-12-06T10:01:00.000Z' }),
    makeTicket({
      id: 'a1',
      code: 'A-001',
      priorityType: 'AGENDADO',
      scheduledTime: '2026-12-06T10:30:00.000Z',
      createdAt: '2026-12-06T10:05:00.000Z',
    }),
    makeTicket({ id: 'p1', code: 'P-001', priorityType: 'PRIORITARIO', createdAt: '2026-12-06T10:10:00.000Z' }),
  ];

  const ranked = rankWaitingTickets(tickets, DEFAULT_QUEUE_SETTINGS, now);
  assert.deepEqual(
    ranked.map((r) => r.ticket.id),
    ['p1', 'a1', 'n1']
  );
});

test('activates anti-starvation boost for NORMAL when consecutivePriorityCalls reaches quota', () => {
  const now = Date.parse('2026-12-06T10:15:00.000Z');
  const settings = { ...DEFAULT_QUEUE_SETTINGS, priorityQuotaBeforeNormal: 2, consecutivePriorityCalls: 2 };
  const tickets: Ticket[] = [
    makeTicket({ id: 'p1', code: 'P-001', priorityType: 'PRIORITARIO', createdAt: '2026-12-06T10:10:00.000Z' }),
    makeTicket({ id: 'n1', code: 'N-001', priorityType: 'NORMAL', createdAt: '2026-12-06T10:05:00.000Z' }),
  ];

  const ranked = rankWaitingTickets(tickets, settings, now);
  assert.equal(ranked[0].ticket.id, 'n1');
  assert.equal(ranked[0].isStarvationBoosted, true);
  assert.equal(nextConsecutivePriorityCount(2, 'NORMAL'), 0);
  assert.equal(nextConsecutivePriorityCount(0, 'PRIORITARIO'), 1);
});

test('promotes aged NORMAL ticket past normalAgingMinutes ahead of AGENDADO', () => {
  const now = Date.parse('2026-12-06T10:45:00.000Z');
  const tickets: Ticket[] = [
    makeTicket({
      id: 'n1',
      code: 'N-001',
      priorityType: 'NORMAL',
      createdAt: '2026-12-06T10:00:00.000Z', // 45m waiting
    }),
    makeTicket({
      id: 'a1',
      code: 'A-001',
      priorityType: 'AGENDADO',
      scheduledTime: '2026-12-06T10:50:00.000Z',
      createdAt: '2026-12-06T10:35:00.000Z',
    }),
  ];

  const ranked = rankWaitingTickets(tickets, DEFAULT_QUEUE_SETTINGS, now);
  assert.equal(ranked[0].ticket.id, 'n1');
  assert.equal(ranked[0].isAged, true);
});

test('selectNextTicketForPhysio respects hybrid queue assignment', () => {
  const now = Date.parse('2026-12-06T10:20:00.000Z');
  const tickets: Ticket[] = [
    makeTicket({
      id: 'p-other',
      code: 'P-001',
      priorityType: 'PRIORITARIO',
      assignedPhysioId: 'physio-2',
      createdAt: '2026-12-06T10:01:00.000Z',
    }),
    makeTicket({
      id: 'n-general',
      code: 'N-001',
      priorityType: 'NORMAL',
      assignedPhysioId: null,
      createdAt: '2026-12-06T10:05:00.000Z',
    }),
    makeTicket({
      id: 'n-mine',
      code: 'N-002',
      priorityType: 'NORMAL',
      assignedPhysioId: 'physio-1',
      createdAt: '2026-12-06T10:06:00.000Z',
    }),
  ];

  const nextForPhysio1 = selectNextTicketForPhysio(tickets, DEFAULT_QUEUE_SETTINGS, 'physio-1', now);
  // physio-1 cannot call p-other (assigned to physio-2); prefers own assigned ticket n-mine within tier
  assert.equal(nextForPhysio1?.ticket.id, 'n-mine');
});

test('recall limit and transitions enforce maxRecalls = 2', () => {
  assert.equal(canRecallTicket({ status: 'CHAMANDO', callCount: 1 }, DEFAULT_QUEUE_SETTINGS), true);
  assert.equal(canRecallTicket({ status: 'CHAMANDO', callCount: 2 }, DEFAULT_QUEUE_SETTINGS), true);
  assert.equal(canRecallTicket({ status: 'CHAMANDO', callCount: 3 }, DEFAULT_QUEUE_SETTINGS), false);
  assert.equal(canTransitionTicket('AUSENTE', 'AGUARDANDO'), true);
  assert.equal(canTransitionTicket('FINALIZADO', 'AGUARDANDO'), false);
});
