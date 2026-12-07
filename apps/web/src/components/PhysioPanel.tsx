import React, { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Clock,
  Megaphone,
  Play,
  Stethoscope,
  UserX,
} from 'lucide-react';
import {
  canRecallTicket,
  rankWaitingTickets,
  selectNextTicketForPhysio,
} from '@vida-ativa/shared';
import { useClinic } from '../context/ClinicContext';
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  formatElapsedSince,
  priorityBadgeClass,
  statusBadgeClass,
} from '../lib/formatters';

export const PhysioPanel: React.FC = () => {
  const {
    user,
    snapshot,
    callNext,
    recallTicket,
    startTicket,
    finishTicket,
    markAbsent,
    pushToast,
  } = useClinic();

  const [selectedRoomId, setSelectedRoomId] = useState<string>(() => {
    return localStorage.getItem('vidaativa:roomId') || '';
  });
  const [actingPhysioId, setActingPhysioId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!selectedRoomId && snapshot.rooms.length > 0) {
      setSelectedRoomId(snapshot.rooms[0].id);
    }
  }, [selectedRoomId, snapshot.rooms]);

  useEffect(() => {
    if (selectedRoomId) {
      localStorage.setItem('vidaativa:roomId', selectedRoomId);
    }
  }, [selectedRoomId]);

  const effectivePhysioId = useMemo(() => {
    if (user?.role === 'FISIOTERAPEUTA') return user.id;
    if (actingPhysioId) return actingPhysioId;
    return snapshot.physios[0]?.id || user?.id || '';
  }, [actingPhysioId, snapshot.physios, user]);

  const activeTicket = useMemo(() => {
    return (
      snapshot.tickets.find(
        (t) =>
          (t.status === 'CHAMANDO' || t.status === 'EM_ATENDIMENTO') &&
          t.calledByPhysioId === effectivePhysioId
      ) ?? null
    );
  }, [snapshot.tickets, effectivePhysioId]);

  const eligibleWaiting = useMemo(() => {
    const filtered = snapshot.tickets.filter(
      (t) => t.status === 'AGUARDANDO' && (!t.assignedPhysioId || t.assignedPhysioId === effectivePhysioId)
    );
    return rankWaitingTickets(filtered, snapshot.settings, nowMs, effectivePhysioId);
  }, [snapshot.tickets, snapshot.settings, nowMs, effectivePhysioId]);

  const nextPreview = useMemo(
    () => selectNextTicketForPhysio(snapshot.tickets, snapshot.settings, effectivePhysioId, nowMs),
    [snapshot.tickets, snapshot.settings, effectivePhysioId, nowMs]
  );

  const runAction = async (fn: () => Promise<unknown>, successMsg?: string) => {
    setBusy(true);
    try {
      await fn();
      if (successMsg) pushToast('success', successMsg);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Falha na operação.');
    } finally {
      setBusy(false);
    }
  };

  const canRecall = activeTicket ? canRecallTicket(activeTicket, snapshot.settings) : false;
  const maxCallsTotal = 1 + snapshot.settings.maxRecalls;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Workstation Controls & Active Patient */}
      <section className="lg:col-span-7 space-y-5">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center">
                <Stethoscope className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">Estação do Fisioterapeuta</h2>
                <p className="text-xs text-slate-500">Selecione sua sala de atendimento para chamar na TV</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {user?.role === 'ADMIN' && (
                <select
                  value={effectivePhysioId}
                  onChange={(e) => setActingPhysioId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {snapshot.physios.map((p) => (
                    <option key={p.id} value={p.id}>
                      Profissional: {p.name}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={selectedRoomId}
                onChange={(e) => setSelectedRoomId(e.target.value)}
                className="rounded-lg border border-teal-300 bg-teal-50/50 text-teal-950 font-semibold px-3 py-2 text-sm"
              >
                {snapshot.rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Active Patient Card OR Call Next CTA */}
        {activeTicket ? (
          <div className="bg-white rounded-2xl border-2 border-teal-500 shadow-md p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className={`text-xs px-3 py-1 rounded-full border font-bold ${statusBadgeClass(activeTicket.status)}`}>
                  {STATUS_LABELS[activeTicket.status]}
                </span>
                <span className={`text-xs px-2.5 py-1 rounded-full border font-medium ${priorityBadgeClass(activeTicket.priorityType)}`}>
                  {PRIORITY_LABELS[activeTicket.priorityType]}
                </span>
              </div>
              <div className="text-sm font-medium text-slate-600 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-teal-600" />
                {activeTicket.status === 'EM_ATENDIMENTO'
                  ? `Em sessão há ${formatElapsedSince(activeTicket.startedAt, nowMs)}`
                  : `Chamada ${activeTicket.callCount} de ${maxCallsTotal}`}
              </div>
            </div>

            <div>
              <div className="text-4xl font-black font-mono text-slate-900">{activeTicket.code}</div>
              <div className="text-2xl font-bold text-slate-800 mt-1">{activeTicket.patientName}</div>
              {activeTicket.notes && (
                <div className="mt-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                  Obs.: {activeTicket.notes}
                </div>
              )}
            </div>

            {activeTicket.status === 'CHAMANDO' && (
              <div className="space-y-3">
                {!canRecall && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium">
                    Limite máximo de {snapshot.settings.maxRecalls} rechamada(s) atingido. Caso o paciente não
                    compareça, registre ausência para liberar a fila.
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <button
                    type="button"
                    disabled={busy || !canRecall}
                    onClick={() =>
                      void runAction(
                        () => recallTicket(activeTicket.id, selectedRoomId),
                        `Rechamada enviada à TV (${activeTicket.callCount + 1}/${maxCallsTotal}).`
                      )
                    }
                    className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-45 text-amber-900 font-semibold text-sm transition cursor-pointer"
                  >
                    <BellRing className="w-4 h-4" />
                    Rechamar ({activeTicket.callCount}/{maxCallsTotal})
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () => startTicket(activeTicket.id),
                        `Atendimento de ${activeTicket.patientName} iniciado.`
                      )
                    }
                    className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-sm transition cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    Iniciar Atendimento
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () => markAbsent(activeTicket.id),
                        `Ausência registrada para ${activeTicket.code}.`
                      )
                    }
                    className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 disabled:opacity-60 text-rose-800 font-semibold text-sm transition cursor-pointer"
                  >
                    <UserX className="w-4 h-4" />
                    Registrar Ausência
                  </button>
                </div>
              </div>
            )}

            {activeTicket.status === 'EM_ATENDIMENTO' && (
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      () => finishTicket(activeTicket.id),
                      `Atendimento de ${activeTicket.code} finalizado.`
                    )
                  }
                  className="flex-1 flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white font-bold text-base transition cursor-pointer"
                >
                  <CheckCircle2 className="w-5 h-5" />
                  Finalizar Atendimento
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-8 text-center space-y-5">
            {nextPreview ? (
              <>
                <div className="text-xs uppercase tracking-wider font-semibold text-teal-700">
                  Próximo da Fila (Prioridade + Anti-Espera)
                </div>
                <div>
                  <div className="text-4xl font-black font-mono text-slate-900">{nextPreview.ticket.code}</div>
                  <div className="text-xl font-semibold text-slate-800 mt-1">{nextPreview.ticket.patientName}</div>
                  <div className="mt-2 flex items-center justify-center gap-2">
                    <span className={`text-xs px-2.5 py-0.5 rounded-full border font-medium ${priorityBadgeClass(nextPreview.ticket.priorityType)}`}>
                      {PRIORITY_LABELS[nextPreview.ticket.priorityType]}
                    </span>
                    <span className="text-xs text-slate-500">
                      {Math.round(nextPreview.waitMinutes)} min aguardando
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy || !selectedRoomId}
                  onClick={() =>
                    void runAction(
                      () => callNext({ roomId: selectedRoomId, physioId: effectivePhysioId }),
                      'Paciente chamado no painel da TV!'
                    )
                  }
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-8 py-4 rounded-2xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-bold text-lg shadow-md transition cursor-pointer"
                >
                  <Megaphone className="w-5 h-5" />
                  Chamar Próximo Paciente
                </button>
              </>
            ) : (
              <div className="py-8 text-slate-500">
                <p className="text-base font-medium text-slate-700">Fila vazia para seu perfil neste momento</p>
                <p className="text-xs mt-1">Assim que a recepção emitir novas senhas, elas aparecerão aqui.</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Right: Hybrid Queue Preview */}
      <aside className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <h3 className="font-bold text-slate-900">Fila Disponível ({eligibleWaiting.length})</h3>
          <span className="text-xs text-slate-500">Sua Fila + Geral</span>
        </div>

        {eligibleWaiting.length === 0 ? (
          <p className="text-sm text-slate-400 text-center py-10">Nenhum paciente aguardando.</p>
        ) : (
          <div className="space-y-2.5">
            {eligibleWaiting.map(({ ticket, waitMinutes, isAssignedToViewer }, idx) => (
              <div
                key={ticket.id}
                className={`rounded-xl border p-3 flex items-center justify-between gap-3 ${
                  idx === 0 ? 'border-teal-300 bg-teal-50/40' : 'border-slate-200'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-slate-900">{ticket.code}</span>
                    <span className="font-medium text-slate-800 truncate">{ticket.patientName}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <span className={`text-[10px] px-2 py-0.5 rounded-full border font-medium ${priorityBadgeClass(ticket.priorityType)}`}>
                      {PRIORITY_LABELS[ticket.priorityType]}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {isAssignedToViewer ? 'Vinculado a você' : 'Fila Geral'} • {Math.round(waitMinutes)} min
                    </span>
                  </div>
                </div>
                {!activeTicket && selectedRoomId && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () =>
                          callNext({
                            roomId: selectedRoomId,
                            physioId: effectivePhysioId,
                            ticketId: ticket.id,
                          }),
                        `Senha ${ticket.code} chamada na TV!`
                      )
                    }
                    className="px-3 py-1.5 rounded-lg border border-teal-200 text-teal-700 hover:bg-teal-50 text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    Chamar
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
};
