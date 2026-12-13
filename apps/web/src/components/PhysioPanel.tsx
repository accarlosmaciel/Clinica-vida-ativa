import React, { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Clock,
  DoorOpen,
  Hourglass,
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
import { formatElapsedSince } from '../lib/formatters';
import { EmptyState, PanelHeader, PriorityBadge, StatusBadge, TicketCard } from './ui';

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
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
      {/* Left: Workstation Controls & Active Patient */}
      <section className="lg:col-span-7 space-y-4 sm:space-y-5">
        <PanelHeader
          icon={<Stethoscope className="w-5 h-5" />}
          title="Estação do Fisioterapeuta"
          subtitle="Selecione sua sala para chamar pacientes na TV"
          right={
            <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
              {user?.role === 'ADMIN' && (
                <select
                  value={effectivePhysioId}
                  onChange={(e) => setActingPhysioId(e.target.value)}
                  className="w-full sm:w-auto rounded-xl border border-slate-300 px-3 py-2 text-base sm:text-sm bg-white"
                >
                  {snapshot.physios.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}

              <div className="relative w-full sm:w-auto">
                <DoorOpen className="w-4 h-4 text-teal-700 absolute left-3 top-3 pointer-events-none" />
                <select
                  value={selectedRoomId}
                  onChange={(e) => setSelectedRoomId(e.target.value)}
                  className="w-full sm:w-auto rounded-xl border border-teal-300 bg-teal-50/60 text-teal-950 font-semibold pl-9 pr-3 py-2 text-base sm:text-sm"
                >
                  {snapshot.rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          }
        />

        {/* Active Patient Card OR Call Next CTA */}
        {activeTicket ? (
          <div className="bg-white rounded-2xl border-2 border-teal-500 shadow-md p-4 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={activeTicket.status} />
                <PriorityBadge
                  priorityType={activeTicket.priorityType}
                  priorityReason={activeTicket.priorityReason}
                />
              </div>
              <div className="text-sm font-semibold text-slate-600 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-teal-600" />
                {activeTicket.status === 'EM_ATENDIMENTO'
                  ? `Sessão: ${formatElapsedSince(activeTicket.startedAt, nowMs)}`
                  : `Chamada ${activeTicket.callCount} de ${maxCallsTotal}`}
              </div>
            </div>

            <div>
              <div className="text-4xl sm:text-5xl font-black font-mono text-slate-900">
                {activeTicket.code}
              </div>
              <div className="text-xl sm:text-2xl font-bold text-slate-800 mt-1">
                {activeTicket.patientName}
              </div>
              {activeTicket.notes && (
                <div className="mt-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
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

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    disabled={busy || !canRecall}
                    onClick={() =>
                      void runAction(
                        () => recallTicket(activeTicket.id, selectedRoomId),
                        `Rechamada enviada à TV (${activeTicket.callCount + 1}/${maxCallsTotal}).`
                      )
                    }
                    className="min-h-[48px] flex items-center justify-center gap-2 py-3 px-4 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-45 text-amber-900 font-semibold text-sm transition cursor-pointer"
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
                    className="min-h-[48px] flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-sm transition cursor-pointer shadow-xs"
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
                    className="min-h-[48px] flex items-center justify-center gap-2 py-3 px-4 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 disabled:opacity-60 text-rose-800 font-semibold text-sm transition cursor-pointer"
                  >
                    <UserX className="w-4 h-4" />
                    Registrar Ausência
                  </button>
                </div>
              </div>
            )}

            {activeTicket.status === 'EM_ATENDIMENTO' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction(
                    () => finishTicket(activeTicket.id),
                    `Atendimento de ${activeTicket.code} finalizado.`
                  )
                }
                className="w-full min-h-[52px] flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white font-bold text-base transition cursor-pointer shadow-xs"
              >
                <CheckCircle2 className="w-5 h-5" />
                Finalizar Atendimento
              </button>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-8 text-center space-y-5">
            {nextPreview ? (
              <>
                <div className="text-xs uppercase tracking-wider font-semibold text-teal-700">
                  Próximo da Fila (Prioridade + Anti-Espera)
                </div>
                <div>
                  <div className="text-4xl sm:text-5xl font-black font-mono text-slate-900">
                    {nextPreview.ticket.code}
                  </div>
                  <div className="text-xl font-bold text-slate-800 mt-1">
                    {nextPreview.ticket.patientName}
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                    <PriorityBadge
                      priorityType={nextPreview.ticket.priorityType}
                      priorityReason={nextPreview.ticket.priorityReason}
                    />
                    <span className="text-xs text-slate-500 inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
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
                  className="w-full sm:w-auto min-h-[54px] inline-flex items-center justify-center gap-2.5 px-8 py-4 rounded-2xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-bold text-base sm:text-lg shadow-md transition cursor-pointer"
                >
                  <Megaphone className="w-5 h-5" />
                  Chamar Próximo Paciente
                </button>
              </>
            ) : (
              <EmptyState
                icon={<Hourglass className="w-6 h-6" />}
                title="Fila vazia para seu perfil neste momento"
                description="Assim que a recepção emitir novas senhas, elas aparecerão aqui automaticamente."
              />
            )}
          </div>
        )}
      </section>

      {/* Right: Hybrid Queue Preview */}
      <aside className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <h3 className="font-bold text-slate-900 flex items-center gap-2">
            <Hourglass className="w-4 h-4 text-teal-600" />
            Fila Disponível ({eligibleWaiting.length})
          </h3>
          <span className="text-xs text-slate-500">Sua Fila + Geral</span>
        </div>

        {eligibleWaiting.length === 0 ? (
          <EmptyState
            icon={<Hourglass className="w-6 h-6" />}
            title="Nenhum paciente aguardando"
          />
        ) : (
          <div className="space-y-2.5">
            {eligibleWaiting.map((item, idx) => (
              <TicketCard
                key={item.ticket.id}
                ticket={item.ticket}
                rankIndex={idx}
                waitMinutes={item.waitMinutes}
                isStarvationBoosted={item.isStarvationBoosted}
                isAged={item.isAged}
                isAssignedToViewer={item.isAssignedToViewer}
                highlight={idx === 0}
                actions={
                  !activeTicket && selectedRoomId ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () =>
                            callNext({
                              roomId: selectedRoomId,
                              physioId: effectivePhysioId,
                              ticketId: item.ticket.id,
                            }),
                          `Senha ${item.ticket.code} chamada na TV!`
                        )
                      }
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-teal-200 bg-teal-50/70 text-teal-700 hover:bg-teal-100 text-xs font-semibold shrink-0 cursor-pointer flex items-center gap-1.5"
                    >
                      <Megaphone className="w-3.5 h-3.5" />
                      Chamar
                    </button>
                  ) : undefined
                }
              />
            ))}
          </div>
        )}
      </aside>
    </div>
  );
};
