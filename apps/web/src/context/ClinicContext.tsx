import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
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
  type QueueSnapshot,
  type SyncMutationResult,
  type Ticket,
  type User,
  type WsMessage,
} from '@vida-ativa/shared';
import { offlineDb } from '../lib/offlineDb';

export interface ToastNotice {
  id: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export interface CreatePatientInput {
  name: string;
  cpf?: string | null;
  phone?: string | null;
  birthDate?: string | null;
  defaultPriority: PriorityType;
  defaultPriorityReason?: PriorityReason | null;
  notes?: string | null;
}

export interface EmitTicketInput {
  patientId?: string | null;
  patientName: string;
  priorityType: PriorityType;
  priorityReason?: PriorityReason | null;
  scheduledTime?: string | null;
  assignedPhysioId?: string | null;
  notes?: string | null;
}

interface ClinicContextValue {
  user: User | null;
  token: string | null;
  snapshot: QueueSnapshot;
  patients: Patient[];
  isOnline: boolean;
  wsConnected: boolean;
  pendingOutbox: OutboxMutation[];
  isSyncing: boolean;
  lastCalledEvent: { ticket: Ticket; isRecall: boolean; seq: number } | null;
  toasts: ToastNotice[];
  dismissToast: (id: string) => void;
  pushToast: (kind: ToastNotice['kind'], message: string) => void;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSnapshot: () => Promise<void>;
  searchPatients: (query: string) => Promise<Patient[]>;
  createPatient: (input: CreatePatientInput) => Promise<Patient>;
  emitTicket: (input: EmitTicketInput) => Promise<Ticket>;
  callNext: (params: { roomId: string; physioId?: string; ticketId?: string }) => Promise<Ticket>;
  recallTicket: (ticketId: string, roomId?: string) => Promise<Ticket>;
  startTicket: (ticketId: string) => Promise<Ticket>;
  finishTicket: (ticketId: string) => Promise<Ticket>;
  markAbsent: (ticketId: string) => Promise<Ticket>;
  reactivateTicket: (ticketId: string) => Promise<Ticket>;
  cancelTicket: (ticketId: string) => Promise<Ticket>;
  reorderTicket: (ticketId: string, direction: 'UP' | 'DOWN' | 'TOP' | 'CLEAR') => Promise<void>;
  syncNow: () => Promise<void>;
  apiFetch: <T>(path: string, init?: RequestInit) => Promise<T>;
}

const EMPTY_SNAPSHOT: QueueSnapshot = {
  tickets: [],
  rooms: [],
  physios: [],
  settings: DEFAULT_QUEUE_SETTINGS,
  recentEvents: [],
  serverTime: new Date().toISOString(),
};

const ClinicContext = createContext<ClinicContextValue | null>(null);

function isNetworkFailure(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  if (err instanceof Error && /Failed to fetch|NetworkError|Load failed|fetch/i.test(err.message)) {
    return true;
  }
  return false;
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export const ClinicProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<QueueSnapshot>(EMPTY_SNAPSHOT);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [wsConnected, setWsConnected] = useState(false);
  const [pendingOutbox, setPendingOutbox] = useState<OutboxMutation[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastCalledEvent, setLastCalledEvent] = useState<{
    ticket: Ticket;
    isRecall: boolean;
    seq: number;
  } | null>(null);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const callSeqRef = useRef(0);
  const seenCallsRef = useRef<Map<string, number>>(new Map());
  const initializedCallsRef = useRef(false);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((kind: ToastNotice['kind'], message: string) => {
    const id = makeUuid();
    setToasts((prev) => [...prev.slice(-4), { id, kind, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5500);
  }, []);

  const emitCalledIfNew = useCallback((ticket: Ticket, isRecall: boolean) => {
    const prevCount = seenCallsRef.current.get(ticket.id) ?? 0;
    if (ticket.callCount > prevCount) {
      seenCallsRef.current.set(ticket.id, ticket.callCount);
      callSeqRef.current += 1;
      setLastCalledEvent({
        ticket,
        isRecall,
        seq: callSeqRef.current,
      });
    }
  }, []);

  const persistSnapshot = useCallback(
    (next: QueueSnapshot) => {
      if (!initializedCallsRef.current) {
        for (const t of next.tickets) {
          if (t.callCount > 0) {
            seenCallsRef.current.set(t.id, t.callCount);
          }
        }
        initializedCallsRef.current = true;
      } else {
        const callingTickets = next.tickets
          .filter((t) => t.status === 'CHAMANDO' && t.callCount > 0)
          .sort((a, b) => Date.parse(b.calledAt || b.updatedAt) - Date.parse(a.calledAt || a.updatedAt));
        for (const t of callingTickets) {
          const prev = seenCallsRef.current.get(t.id) ?? 0;
          if (t.callCount > prev) {
            emitCalledIfNew(t, t.callCount > 1);
            break;
          }
        }
      }
      setSnapshot(next);
      void offlineDb.setSnapshot(next);
    },
    [emitCalledIfNew]
  );

  const apiFetch = useCallback(async <T,>(path: string, init?: RequestInit): Promise<T> => {
    const headers = new Headers(init?.headers);
    if (!headers.has('Content-Type') && init?.body) {
      headers.set('Content-Type', 'application/json');
    }
    if (tokenRef.current) {
      headers.set('Authorization', `Bearer ${tokenRef.current}`);
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15000);
    let res: Response;
    try {
      res = await fetch(path, {
        ...init,
        headers,
        signal: init?.signal ?? controller.signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error('Tempo limite ao conectar ao servidor. Verifique sua conexão.');
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
    }
    if (!res.ok) {
      let msg = `Erro ${res.status}`;
      try {
        const body = (await res.json()) as { error?: string };
        if (body?.error) msg = body.error;
      } catch {
        // ignore JSON parse error
      }
      throw new Error(msg);
    }
    return (await res.json()) as T;
  }, []);

  // Load cached offline session, snapshot, patients, and outbox on boot
  useEffect(() => {
    (async () => {
      try {
        const [savedSession, savedSnapshot, savedPatients, savedOutbox] = await Promise.all([
          offlineDb.getSession(),
          offlineDb.getSnapshot(),
          offlineDb.getPatients(),
          offlineDb.getOutbox(),
        ]);
        if (savedSession) {
          setToken(savedSession.token);
          setUser(savedSession.user);
        }
        if (savedSnapshot) {
          setSnapshot(savedSnapshot);
        }
        if (savedPatients.length) {
          setPatients(savedPatients);
        }
        if (savedOutbox.length) {
          setPendingOutbox(savedOutbox);
        }
      } catch {
        // ignore corrupted local storage on boot
      }
    })();
  }, []);

  const refreshSnapshot = useCallback(async () => {
    try {
      const path = tokenRef.current ? '/api/queue/snapshot' : '/api/tv/snapshot';
      const data = await apiFetch<QueueSnapshot>(path);
      persistSnapshot(data);
      setIsOnline(true);
    } catch (err) {
      if (isNetworkFailure(err)) {
        setIsOnline(false);
      }
    }
  }, [apiFetch, persistSnapshot]);

  const syncNow = useCallback(async () => {
    const outbox = await offlineDb.getOutbox();
    setPendingOutbox(outbox);
    if (!outbox.length || !tokenRef.current) return;

    setIsSyncing(true);
    try {
      const res = await apiFetch<{ results: SyncMutationResult[]; snapshot: QueueSnapshot }>(
        '/api/sync/batch',
        {
          method: 'POST',
          body: JSON.stringify({ mutations: outbox }),
        }
      );

      const processedIds = outbox.map((m) => m.clientMutationId);
      await offlineDb.removeOutboxItems(processedIds);
      setPendingOutbox([]);
      persistSnapshot(res.snapshot);
      setIsOnline(true);

      const conflicts = res.results.filter((r) => r.status === 'CONFLICT_RESOLVED' || r.status === 'REJECTED');
      const appliedCount = res.results.filter((r) => r.status === 'APPLIED').length;

      if (appliedCount > 0) {
        pushToast('success', `${appliedCount} ação(ões) offline sincronizada(s) com sucesso.`);
      }
      for (const c of conflicts) {
        pushToast('warning', `Conflito resolvido: ${c.reason || 'Estado atualizado pelo servidor.'}`);
      }
    } catch (err) {
      if (isNetworkFailure(err)) {
        setIsOnline(false);
      } else {
        pushToast('error', err instanceof Error ? err.message : 'Falha ao sincronizar.');
      }
    } finally {
      setIsSyncing(false);
    }
  }, [apiFetch, persistSnapshot, pushToast]);

  // Listen to browser online/offline events
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void syncNow().then(() => refreshSnapshot());
    };
    const onOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshSnapshot, syncNow]);

  // WebSocket live subscription with HTTP polling fallback (for serverless/Vercel)
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let pollTimer: number | null = null;
    let everConnectedWs = false;
    let disposed = false;

    function connect() {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws`;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        setWsConnected(false);
        return;
      }

      ws.onopen = () => {
        everConnectedWs = true;
        setWsConnected(true);
        setIsOnline(true);
        void syncNow();
        pingTimer = window.setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25000);
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as WsMessage;
          if (msg.type === 'snapshot' || msg.type === 'queue:updated') {
            persistSnapshot(msg.payload);
          } else if (msg.type === 'ticket:called') {
            emitCalledIfNew(msg.payload.ticket, msg.payload.isRecall);
          } else if (msg.type === 'settings:updated') {
            persistSnapshot({ ...snapshotRef.current, settings: msg.payload });
          }
        } catch {
          // ignore malformed WS payload
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (pingTimer) clearInterval(pingTimer);
        if (!disposed) {
          const retryMs = everConnectedWs ? 3000 : 20000;
          reconnectTimer = window.setTimeout(connect, retryMs);
        }
      };

      ws.onerror = () => {
        ws?.close();
      };
    }

    connect();
    void refreshSnapshot();

    pollTimer = window.setInterval(() => {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        void refreshSnapshot();
        void syncNow();
      }
    }, 4000);

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (pollTimer) clearInterval(pollTimer);
      ws?.close();
    };
  }, [emitCalledIfNew, persistSnapshot, refreshSnapshot, syncNow]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      tokenRef.current = res.token;
      setToken(res.token);
      setUser(res.user);
      try {
        await offlineDb.setSession({ token: res.token, user: res.user });
      } catch {
        // ignore storage errors on restricted mobile browsers
      }
      await refreshSnapshot();
      try {
        const pRes = await apiFetch<{ patients: Patient[] }>('/api/patients');
        setPatients(pRes.patients);
        await offlineDb.setPatients(pRes.patients);
      } catch {
        // Ignore if TV role cannot list patients
      }
    },
    [apiFetch, refreshSnapshot]
  );

  const logout = useCallback(async () => {
    tokenRef.current = null;
    setToken(null);
    setUser(null);
    await offlineDb.clearSession();
  }, []);

  const enqueueOffline = useCallback(async (mutation: OutboxMutation) => {
    await offlineDb.enqueueOutbox(mutation);
    const updated = await offlineDb.getOutbox();
    setPendingOutbox(updated);
    setIsOnline(false);
  }, []);

  const searchPatients = useCallback(
    async (query: string): Promise<Patient[]> => {
      const trimmed = query.trim().toLowerCase();
      if (isOnline && tokenRef.current) {
        try {
          const data = await apiFetch<{ patients: Patient[] }>(
            `/api/patients?q=${encodeURIComponent(query)}`
          );
          if (!trimmed) {
            setPatients(data.patients);
            void offlineDb.setPatients(data.patients);
          }
          return data.patients;
        } catch (err) {
          if (!isNetworkFailure(err)) throw err;
        }
      }
      // Offline local search
      const cached = await offlineDb.getPatients();
      if (!trimmed) return cached;
      return cached.filter(
        (p) =>
          p.name.toLowerCase().includes(trimmed) ||
          (p.cpf && p.cpf.toLowerCase().includes(trimmed)) ||
          (p.phone && p.phone.toLowerCase().includes(trimmed))
      );
    },
    [apiFetch, isOnline]
  );

  const createPatient = useCallback(
    async (input: CreatePatientInput): Promise<Patient> => {
      const id = makeUuid();
      if (isOnline) {
        try {
          const data = await apiFetch<{ patient: Patient }>('/api/patients', {
            method: 'POST',
            body: JSON.stringify({ id, ...input }),
          });
          const nextPatients = [data.patient, ...patients.filter((p) => p.id !== data.patient.id)];
          setPatients(nextPatients);
          void offlineDb.setPatients(nextPatients);
          return data.patient;
        } catch (err) {
          if (!isNetworkFailure(err)) throw err;
        }
      }

      const now = new Date().toISOString();
      const offlinePatient: Patient = {
        id,
        name: input.name.trim(),
        cpf: input.cpf ?? null,
        phone: input.phone ?? null,
        birthDate: input.birthDate ?? null,
        defaultPriority: input.defaultPriority,
        defaultPriorityReason: input.defaultPriorityReason ?? null,
        notes: input.notes ?? null,
        createdAt: now,
        updatedAt: now,
      };
      const nextPatients = [offlinePatient, ...patients];
      setPatients(nextPatients);
      await offlineDb.setPatients(nextPatients);
      await enqueueOffline({
        clientMutationId: makeUuid(),
        action: 'PATIENT_CREATE',
        entityId: id,
        baseVersion: null,
        payload: offlinePatient as unknown as Record<string, unknown>,
        clientTimestamp: now,
      });
      pushToast('warning', `Paciente ${offlinePatient.name} salvo offline. Será sincronizado ao reconectar.`);
      return offlinePatient;
    },
    [apiFetch, enqueueOffline, isOnline, patients, pushToast]
  );

  const emitTicket = useCallback(
    async (input: EmitTicketInput): Promise<Ticket> => {
      const id = makeUuid();
      if (isOnline) {
        try {
          const res = await apiFetch<{ ticket: Ticket; snapshot: QueueSnapshot }>('/api/tickets', {
            method: 'POST',
            body: JSON.stringify({ id, ...input }),
          });
          persistSnapshot(res.snapshot);
          return res.ticket;
        } catch (err) {
          if (!isNetworkFailure(err)) throw err;
        }
      }

      const seq = await offlineDb.nextOfflineSequence();
      const now = new Date().toISOString();
      const code = formatTicketCode(input.priorityType, seq, true);
      const assignedPhysio = snapshotRef.current.physios.find((p) => p.id === input.assignedPhysioId);

      const ticket: Ticket = {
        id,
        code,
        patientId: input.patientId ?? null,
        patientName: input.patientName.trim(),
        priorityType: input.priorityType,
        priorityReason: input.priorityReason ?? null,
        scheduledTime: input.scheduledTime ?? null,
        assignedPhysioId: input.assignedPhysioId ?? null,
        assignedPhysioName: assignedPhysio?.name ?? null,
        roomId: null,
        roomName: null,
        calledByPhysioId: null,
        calledByPhysioName: null,
        status: 'AGUARDANDO',
        callCount: 0,
        manualOrder: null,
        notes: input.notes ?? null,
        version: 1,
        createdAt: now,
        calledAt: null,
        startedAt: null,
        finishedAt: null,
        updatedAt: now,
      };

      const cur = snapshotRef.current;
      persistSnapshot({
        ...cur,
        tickets: [...cur.tickets, ticket],
      });

      await enqueueOffline({
        clientMutationId: makeUuid(),
        action: 'TICKET_CREATE',
        entityId: id,
        baseVersion: null,
        payload: {
          code,
          patientId: ticket.patientId,
          patientName: ticket.patientName,
          priorityType: ticket.priorityType,
          priorityReason: ticket.priorityReason,
          scheduledTime: ticket.scheduledTime,
          assignedPhysioId: ticket.assignedPhysioId,
          notes: ticket.notes,
        },
        clientTimestamp: now,
      });

      pushToast('warning', `Senha ${code} emitida em modo offline.`);
      return ticket;
    },
    [apiFetch, enqueueOffline, isOnline, persistSnapshot, pushToast]
  );

  const callNext = useCallback(
    async (params: { roomId: string; physioId?: string; ticketId?: string }): Promise<Ticket> => {
      if (isOnline) {
        try {
          const res = await apiFetch<{ ticket: Ticket; snapshot: QueueSnapshot }>('/api/tickets/call-next', {
            method: 'POST',
            body: JSON.stringify(params),
          });
          persistSnapshot(res.snapshot);
          return res.ticket;
        } catch (err) {
          if (!isNetworkFailure(err)) throw err;
        }
      }

      const cur = snapshotRef.current;
      const physioId = params.physioId || user?.id || '';
      const room = cur.rooms.find((r) => r.id === params.roomId);
      if (!room) throw new Error('Sala não encontrada.');

      let target: Ticket | undefined;
      if (params.ticketId) {
        target = cur.tickets.find((t) => t.id === params.ticketId && t.status === 'AGUARDANDO');
      } else {
        target = selectNextTicketForPhysio(cur.tickets, cur.settings, physioId)?.ticket;
      }
      if (!target) throw new Error('Não há pacientes aguardando na fila disponível.');

      const now = new Date().toISOString();
      const updatedTicket: Ticket = {
        ...target,
        status: 'CHAMANDO',
        roomId: room.id,
        roomName: room.name,
        calledByPhysioId: physioId,
        calledByPhysioName: user?.name ?? null,
        callCount: target.callCount + 1,
        manualOrder: null,
        calledAt: now,
        updatedAt: now,
        version: target.version + 1,
      };

      persistSnapshot({
        ...cur,
        tickets: cur.tickets.map((t) => (t.id === updatedTicket.id ? updatedTicket : t)),
        settings: {
          ...cur.settings,
          consecutivePriorityCalls: nextConsecutivePriorityCount(
            cur.settings.consecutivePriorityCalls,
            target.priorityType
          ),
        },
      });

      await enqueueOffline({
        clientMutationId: makeUuid(),
        action: 'TICKET_CALL',
        entityId: target.id,
        baseVersion: target.version,
        payload: { physioId, roomId: room.id },
        clientTimestamp: now,
      });
      pushToast('warning', `Chamada de ${updatedTicket.code} registrada offline.`);
      return updatedTicket;
    },
    [apiFetch, enqueueOffline, isOnline, persistSnapshot, pushToast, user]
  );

  const recallTicket = useCallback(
    async (ticketId: string, roomId?: string): Promise<Ticket> => {
      if (isOnline) {
        try {
          const res = await apiFetch<{ ticket: Ticket; snapshot: QueueSnapshot }>(
            `/api/tickets/${ticketId}/recall`,
            { method: 'POST', body: JSON.stringify({ roomId }) }
          );
          persistSnapshot(res.snapshot);
          return res.ticket;
        } catch (err) {
          if (!isNetworkFailure(err)) throw err;
        }
      }

      const cur = snapshotRef.current;
      const target = cur.tickets.find((t) => t.id === ticketId);
      if (!target) throw new Error('Senha não encontrada.');
      if (!canRecallTicket(target, cur.settings)) {
        throw new Error(`Limite de ${cur.settings.maxRecalls} rechamadas atingido.`);
      }

      const now = new Date().toISOString();
      const updated: Ticket = {
        ...target,
        callCount: target.callCount + 1,
        calledAt: now,
        updatedAt: now,
        version: target.version + 1,
      };
      persistSnapshot({
        ...cur,
        tickets: cur.tickets.map((t) => (t.id === ticketId ? updated : t)),
      });
      await enqueueOffline({
        clientMutationId: makeUuid(),
        action: 'TICKET_RECALL',
        entityId: ticketId,
        baseVersion: target.version,
        payload: { roomId: roomId ?? target.roomId },
        clientTimestamp: now,
      });
      return updated;
    },
    [apiFetch, enqueueOffline, isOnline, persistSnapshot]
  );

  const mutateTicketTransition = useCallback(
    async (
      ticketId: string,
      endpoint: 'start' | 'finish' | 'absent' | 'reactivate' | 'cancel',
      targetStatus: Ticket['status'],
      action: OutboxMutation['action']
    ): Promise<Ticket> => {
      if (isOnline) {
        try {
          const res = await apiFetch<{ ticket: Ticket; snapshot: QueueSnapshot }>(
            `/api/tickets/${ticketId}/${endpoint}`,
            { method: 'POST', body: JSON.stringify({}) }
          );
          persistSnapshot(res.snapshot);
          return res.ticket;
        } catch (err) {
          if (!isNetworkFailure(err)) throw err;
        }
      }

      const cur = snapshotRef.current;
      const target = cur.tickets.find((t) => t.id === ticketId);
      if (!target) throw new Error('Senha não encontrada.');
      if (!canTransitionTicket(target.status, targetStatus)) {
        throw new Error(`Transição inválida de ${target.status} para ${targetStatus}.`);
      }
      const now = new Date().toISOString();
      const updated: Ticket = {
        ...target,
        status: targetStatus,
        startedAt: targetStatus === 'EM_ATENDIMENTO' ? target.startedAt || now : target.startedAt,
        finishedAt: targetStatus === 'FINALIZADO' ? now : target.finishedAt,
        roomId: targetStatus === 'AGUARDANDO' ? null : target.roomId,
        roomName: targetStatus === 'AGUARDANDO' ? null : target.roomName,
        calledByPhysioId: targetStatus === 'AGUARDANDO' ? null : target.calledByPhysioId,
        callCount: targetStatus === 'AGUARDANDO' ? 0 : target.callCount,
        calledAt: targetStatus === 'AGUARDANDO' ? null : target.calledAt,
        updatedAt: now,
        version: target.version + 1,
      };
      persistSnapshot({
        ...cur,
        tickets: cur.tickets.map((t) => (t.id === ticketId ? updated : t)),
      });
      await enqueueOffline({
        clientMutationId: makeUuid(),
        action,
        entityId: ticketId,
        baseVersion: target.version,
        payload: {},
        clientTimestamp: now,
      });
      pushToast('warning', `Ação em ${updated.code} salva na fila offline.`);
      return updated;
    },
    [apiFetch, enqueueOffline, isOnline, persistSnapshot, pushToast]
  );

  const startTicket = useCallback(
    (id: string) => mutateTicketTransition(id, 'start', 'EM_ATENDIMENTO', 'TICKET_START'),
    [mutateTicketTransition]
  );
  const finishTicket = useCallback(
    (id: string) => mutateTicketTransition(id, 'finish', 'FINALIZADO', 'TICKET_FINISH'),
    [mutateTicketTransition]
  );
  const markAbsent = useCallback(
    (id: string) => mutateTicketTransition(id, 'absent', 'AUSENTE', 'TICKET_ABSENT'),
    [mutateTicketTransition]
  );
  const reactivateTicket = useCallback(
    (id: string) => mutateTicketTransition(id, 'reactivate', 'AGUARDANDO', 'TICKET_REACTIVATE'),
    [mutateTicketTransition]
  );
  const cancelTicket = useCallback(
    (id: string) => mutateTicketTransition(id, 'cancel', 'CANCELADO', 'TICKET_CANCEL'),
    [mutateTicketTransition]
  );

  const reorderTicket = useCallback(
    async (ticketId: string, direction: 'UP' | 'DOWN' | 'TOP' | 'CLEAR') => {
      if (isOnline) {
        try {
          const res = await apiFetch<{ snapshot: QueueSnapshot }>(`/api/tickets/${ticketId}/reorder`, {
            method: 'POST',
            body: JSON.stringify({ direction }),
          });
          persistSnapshot(res.snapshot);
          return;
        } catch (err) {
          if (!isNetworkFailure(err)) throw err;
        }
      }

      const cur = snapshotRef.current;
      const ranked = rankWaitingTickets(cur.tickets, cur.settings);
      const ids = ranked.map((r) => r.ticket.id);
      const idx = ids.indexOf(ticketId);
      if (idx === -1) return;

      if (direction === 'TOP' && idx > 0) {
        ids.splice(idx, 1);
        ids.unshift(ticketId);
      } else if (direction === 'UP' && idx > 0) {
        [ids[idx - 1], ids[idx]] = [ids[idx], ids[idx - 1]];
      } else if (direction === 'DOWN' && idx < ids.length - 1) {
        [ids[idx + 1], ids[idx]] = [ids[idx], ids[idx + 1]];
      }

      const now = new Date().toISOString();
      const orderMap = new Map(ids.map((id, i) => [id, direction === 'CLEAR' ? null : (i + 1) * 10]));
      persistSnapshot({
        ...cur,
        tickets: cur.tickets.map((t) =>
          orderMap.has(t.id) ? { ...t, manualOrder: orderMap.get(t.id) ?? null, updatedAt: now } : t
        ),
      });

      await enqueueOffline({
        clientMutationId: makeUuid(),
        action: 'TICKET_REORDER',
        entityId: ticketId,
        baseVersion: null,
        payload: { direction },
        clientTimestamp: now,
      });
    },
    [apiFetch, enqueueOffline, isOnline, persistSnapshot]
  );

  const value = useMemo<ClinicContextValue>(
    () => ({
      user,
      token,
      snapshot,
      patients,
      isOnline,
      wsConnected,
      pendingOutbox,
      isSyncing,
      lastCalledEvent,
      toasts,
      dismissToast,
      pushToast,
      login,
      logout,
      refreshSnapshot,
      searchPatients,
      createPatient,
      emitTicket,
      callNext,
      recallTicket,
      startTicket,
      finishTicket,
      markAbsent,
      reactivateTicket,
      cancelTicket,
      reorderTicket,
      syncNow,
      apiFetch,
    }),
    [
      user,
      token,
      snapshot,
      patients,
      isOnline,
      wsConnected,
      pendingOutbox,
      isSyncing,
      lastCalledEvent,
      toasts,
      dismissToast,
      pushToast,
      login,
      logout,
      refreshSnapshot,
      searchPatients,
      createPatient,
      emitTicket,
      callNext,
      recallTicket,
      startTicket,
      finishTicket,
      markAbsent,
      reactivateTicket,
      cancelTicket,
      reorderTicket,
      syncNow,
      apiFetch,
    ]
  );

  return <ClinicContext.Provider value={value}>{children}</ClinicContext.Provider>;
};

export function useClinic() {
  const ctx = useContext(ClinicContext);
  if (!ctx) throw new Error('useClinic must be used within ClinicProvider');
  return ctx;
}
