import type { PriorityType, QueueSettings, Ticket, TicketStatus } from './types.js';

export const DEFAULT_QUEUE_SETTINGS: QueueSettings = {
  id: 'default',
  clinicName: 'Clínica Vida Ativa',
  maxRecalls: 2,
  priorityQuotaBeforeNormal: 2,
  normalAgingMinutes: 30,
  scheduledGraceMinutes: 15,
  tvSoundEnabled: true,
  tvVoiceEnabled: true,
  tvShowPatientName: true,
  consecutivePriorityCalls: 0,
  updatedAt: new Date(0).toISOString(),
};

/**
 * Valid state transitions for queue tickets, used identically by server and offline client.
 */
export const VALID_TICKET_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  AGUARDANDO: ['CHAMANDO', 'CANCELADO'],
  CHAMANDO: ['CHAMANDO', 'EM_ATENDIMENTO', 'AUSENTE', 'AGUARDANDO', 'CANCELADO'],
  EM_ATENDIMENTO: ['FINALIZADO', 'AUSENTE', 'CANCELADO'],
  FINALIZADO: [],
  AUSENTE: ['AGUARDANDO', 'CANCELADO'],
  CANCELADO: [],
};

export function canTransitionTicket(from: TicketStatus, to: TicketStatus): boolean {
  return VALID_TICKET_TRANSITIONS[from].includes(to);
}

/**
 * Total calls allowed = 1 initial call + maxRecalls recalls.
 */
export function canRecallTicket(ticket: Pick<Ticket, 'status' | 'callCount'>, settings: Pick<QueueSettings, 'maxRecalls'>): boolean {
  if (ticket.status !== 'CHAMANDO') return false;
  return ticket.callCount < 1 + settings.maxRecalls;
}

export function getPriorityPrefix(priorityType: PriorityType): string {
  switch (priorityType) {
    case 'PRIORITARIO':
      return 'P';
    case 'AGENDADO':
      return 'A';
    case 'NORMAL':
    default:
      return 'N';
  }
}

export function formatTicketCode(priorityType: PriorityType, sequence: number, isOffline = false): string {
  const prefix = getPriorityPrefix(priorityType);
  const padded = String(sequence).padStart(3, '0');
  return isOffline ? `${prefix}-OFF-${padded}` : `${prefix}-${padded}`;
}

/**
 * Computes effective scheduling tier and score for sorting waiting tickets.
 * Lower tier number = higher priority.
 *
 * Rules:
 * - Manual reorder (`manualOrder !== null`) puts explicitly prioritized tickets ahead of automatic scoring.
 * - Anti-starvation: if `consecutivePriorityCalls >= priorityQuotaBeforeNormal`, `NORMAL` tickets are boosted to tier 0.
 * - Aging: any `NORMAL` ticket waiting >= `normalAgingMinutes` is promoted to tier 1 (same tier as `AGENDADO` due).
 * - `AGENDADO`: gets tier 1 when within `scheduledGraceMinutes` of `scheduledTime` (or past due), otherwise waits as tier 2 until near appointment time.
 * - `PRIORITARIO`: tier 1 (or tier 0 when anti-starvation is not triggered).
 */
export interface RankedTicket {
  ticket: Ticket;
  effectiveTier: number;
  waitMinutes: number;
  isStarvationBoosted: boolean;
  isAged: boolean;
  isAssignedToViewer: boolean;
}

export function rankWaitingTickets(
  tickets: Ticket[],
  settings: QueueSettings,
  nowMs: number = Date.now(),
  viewerPhysioId: string | null = null
): RankedTicket[] {
  const waiting = tickets.filter((t) => t.status === 'AGUARDANDO');
  const hasWaitingNormal = waiting.some((t) => t.priorityType === 'NORMAL');
  const antiStarvationActive =
    hasWaitingNormal &&
    settings.priorityQuotaBeforeNormal > 0 &&
    settings.consecutivePriorityCalls >= settings.priorityQuotaBeforeNormal;

  const ranked = waiting.map((ticket): RankedTicket => {
    const createdMs = Date.parse(ticket.createdAt) || nowMs;
    const waitMinutes = Math.max(0, (nowMs - createdMs) / 60000);
    const isAssignedToViewer = Boolean(viewerPhysioId && ticket.assignedPhysioId === viewerPhysioId);

    // Explicit manual override from reception takes top precedence
    if (ticket.manualOrder !== null && ticket.manualOrder !== undefined) {
      return {
        ticket,
        effectiveTier: -1,
        waitMinutes,
        isStarvationBoosted: false,
        isAged: false,
        isAssignedToViewer,
      };
    }

    if (ticket.priorityType === 'NORMAL') {
      if (antiStarvationActive) {
        return {
          ticket,
          effectiveTier: 0,
          waitMinutes,
          isStarvationBoosted: true,
          isAged: waitMinutes >= settings.normalAgingMinutes,
          isAssignedToViewer,
        };
      }
      if (waitMinutes >= settings.normalAgingMinutes) {
        return {
          ticket,
          effectiveTier: 1,
          waitMinutes,
          isStarvationBoosted: false,
          isAged: true,
          isAssignedToViewer,
        };
      }
      return {
        ticket,
        effectiveTier: 3,
        waitMinutes,
        isStarvationBoosted: false,
        isAged: false,
        isAssignedToViewer,
      };
    }

    if (ticket.priorityType === 'PRIORITARIO') {
      return {
        ticket,
        effectiveTier: 1,
        waitMinutes,
        isStarvationBoosted: false,
        isAged: false,
        isAssignedToViewer,
      };
    }

    // AGENDADO
    let isScheduleDue = true;
    if (ticket.scheduledTime) {
      const schedMs = Date.parse(ticket.scheduledTime);
      if (!Number.isNaN(schedMs)) {
        const minutesUntilScheduled = (schedMs - nowMs) / 60000;
        isScheduleDue = minutesUntilScheduled <= settings.scheduledGraceMinutes;
      }
    }

    return {
      ticket,
      effectiveTier: isScheduleDue ? 2 : 3,
      waitMinutes,
      isStarvationBoosted: false,
      isAged: false,
      isAssignedToViewer,
    };
  });

  ranked.sort((a, b) => {
    // 1. Manual order first
    if (a.effectiveTier === -1 && b.effectiveTier === -1) {
      const orderDiff = (a.ticket.manualOrder ?? 0) - (b.ticket.manualOrder ?? 0);
      if (orderDiff !== 0) return orderDiff;
    } else if (a.effectiveTier !== b.effectiveTier) {
      return a.effectiveTier - b.effectiveTier;
    }

    // 2. When evaluating for a specific physiotherapist, prefer patients explicitly assigned to them within the same tier
    if (viewerPhysioId && a.isAssignedToViewer !== b.isAssignedToViewer) {
      return a.isAssignedToViewer ? -1 : 1;
    }

    // 3. Within scheduled tier, earlier scheduledTime goes first
    if (a.ticket.priorityType === 'AGENDADO' && b.ticket.priorityType === 'AGENDADO') {
      const aSched = a.ticket.scheduledTime ? Date.parse(a.ticket.scheduledTime) : Number.MAX_SAFE_INTEGER;
      const bSched = b.ticket.scheduledTime ? Date.parse(b.ticket.scheduledTime) : Number.MAX_SAFE_INTEGER;
      if (!Number.isNaN(aSched) && !Number.isNaN(bSched) && aSched !== bSched) {
        return aSched - bSched;
      }
    }

    // 4. FIFO by arrival time
    const aCreated = Date.parse(a.ticket.createdAt) || 0;
    const bCreated = Date.parse(b.ticket.createdAt) || 0;
    if (aCreated !== bCreated) return aCreated - bCreated;

    return a.ticket.code.localeCompare(b.ticket.code);
  });

  return ranked;
}

/**
 * Selects the next ticket a physiotherapist should call in the hybrid queue:
 * eligible = waiting tickets that are either unassigned (general queue) or assigned to `physioId`.
 */
export function selectNextTicketForPhysio(
  tickets: Ticket[],
  settings: QueueSettings,
  physioId: string,
  nowMs: number = Date.now()
): RankedTicket | null {
  const eligible = tickets.filter(
    (t) => t.status === 'AGUARDANDO' && (!t.assignedPhysioId || t.assignedPhysioId === physioId)
  );
  const ranked = rankWaitingTickets(eligible, settings, nowMs, physioId);
  return ranked[0] ?? null;
}

/**
 * Updates consecutive priority call counter after calling a ticket.
 */
export function nextConsecutivePriorityCount(
  currentCount: number,
  calledPriority: PriorityType
): number {
  if (calledPriority === 'NORMAL') {
    return 0;
  }
  return currentCount + 1;
}
