export type UserRole = 'ADMIN' | 'RECEPCAO' | 'FISIOTERAPEUTA' | 'TV';

export type PriorityType = 'PRIORITARIO' | 'AGENDADO' | 'NORMAL';

export type PriorityReason =
  | 'IDOSO'
  | 'GESTANTE'
  | 'PCD'
  | 'LACTANTE'
  | 'CRIANCA_COLO'
  | 'AGENDADO'
  | 'OUTRO';

export type TicketStatus =
  | 'AGUARDANDO'
  | 'CHAMANDO'
  | 'EM_ATENDIMENTO'
  | 'FINALIZADO'
  | 'AUSENTE'
  | 'CANCELADO';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  specialty: string | null;
  active: boolean;
  createdAt: string;
}

export interface Room {
  id: string;
  name: string;
  code: string;
  description: string | null;
  active: boolean;
  createdAt: string;
}

export interface Patient {
  id: string;
  name: string;
  cpf: string | null;
  phone: string | null;
  birthDate: string | null;
  defaultPriority: PriorityType;
  defaultPriorityReason: PriorityReason | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Ticket {
  id: string;
  code: string;
  patientId: string | null;
  patientName: string;
  priorityType: PriorityType;
  priorityReason: PriorityReason | null;
  scheduledTime: string | null;
  assignedPhysioId: string | null;
  assignedPhysioName?: string | null;
  roomId: string | null;
  roomName?: string | null;
  calledByPhysioId: string | null;
  calledByPhysioName?: string | null;
  status: TicketStatus;
  callCount: number;
  manualOrder: number | null;
  notes: string | null;
  version: number;
  createdAt: string;
  calledAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: string;
}

export interface QueueSettings {
  id: string;
  clinicName: string;
  maxRecalls: number;
  priorityQuotaBeforeNormal: number;
  normalAgingMinutes: number;
  scheduledGraceMinutes: number;
  tvSoundEnabled: boolean;
  tvVoiceEnabled: boolean;
  tvShowPatientName: boolean;
  consecutivePriorityCalls: number;
  updatedAt: string;
}

export interface TicketEvent {
  id: string;
  ticketId: string;
  ticketCode: string;
  action:
    | 'CREATED'
    | 'CALLED'
    | 'RECALLED'
    | 'STARTED'
    | 'FINISHED'
    | 'ABSENT'
    | 'REACTIVATED'
    | 'REORDERED'
    | 'CANCELLED'
    | 'UPDATED';
  actorUserId: string | null;
  actorName: string | null;
  roomId: string | null;
  roomName: string | null;
  details: string | null;
  createdAt: string;
}

export type MutationAction =
  | 'TICKET_CREATE'
  | 'TICKET_CALL'
  | 'TICKET_RECALL'
  | 'TICKET_START'
  | 'TICKET_FINISH'
  | 'TICKET_ABSENT'
  | 'TICKET_REACTIVATE'
  | 'TICKET_REORDER'
  | 'TICKET_CANCEL'
  | 'PATIENT_CREATE';

export interface OutboxMutation {
  clientMutationId: string;
  action: MutationAction;
  entityId: string;
  baseVersion: number | null;
  payload: Record<string, unknown>;
  clientTimestamp: string;
}

export interface SyncMutationResult {
  clientMutationId: string;
  status: 'APPLIED' | 'DUPLICATE_IGNORED' | 'CONFLICT_RESOLVED' | 'REJECTED';
  reason?: string;
  ticket?: Ticket;
  patient?: Patient;
}

export interface QueueSnapshot {
  tickets: Ticket[];
  rooms: Room[];
  physios: Pick<User, 'id' | 'name' | 'specialty' | 'active'>[];
  settings: QueueSettings;
  recentEvents: TicketEvent[];
  serverTime: string;
}

export type WsMessage =
  | { type: 'snapshot'; payload: QueueSnapshot }
  | { type: 'ticket:called'; payload: { ticket: Ticket; isRecall: boolean } }
  | { type: 'queue:updated'; payload: QueueSnapshot }
  | { type: 'settings:updated'; payload: QueueSettings }
  | { type: 'pong'; payload: { serverTime: string } };

export interface ReportsSummary {
  from: string;
  to: string;
  totalTickets: number;
  finishedCount: number;
  absentCount: number;
  cancelledCount: number;
  waitingNowCount: number;
  avgWaitMinutes: number;
  avgDurationMinutes: number;
  absentRatePercent: number;
  byPriority: Array<{
    priorityType: PriorityType;
    total: number;
    finished: number;
    absent: number;
    avgWaitMinutes: number;
  }>;
  byPhysio: Array<{
    physioId: string;
    physioName: string;
    finishedCount: number;
    absentCount: number;
    avgDurationMinutes: number;
  }>;
  peakHours: Array<{
    hour: number;
    label: string;
    total: number;
    finished: number;
  }>;
}
