import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  Clock,
  RotateCcw,
  Search,
  TicketPlus,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { rankWaitingTickets, type Patient, type PriorityReason, type PriorityType } from '@vida-ativa/shared';
import { useClinic } from '../context/ClinicContext';
import {
  PRIORITY_LABELS,
  PRIORITY_REASON_LABELS,
  STATUS_LABELS,
  formatTimeShort,
  priorityBadgeClass,
  statusBadgeClass,
} from '../lib/formatters';

export const ReceptionPanel: React.FC = () => {
  const {
    snapshot,
    searchPatients,
    createPatient,
    emitTicket,
    reorderTicket,
    reactivateTicket,
    cancelTicket,
    markAbsent,
    pushToast,
  } = useClinic();

  const [tab, setTab] = useState<'WAITING' | 'ACTIVE' | 'ABSENT'>('WAITING');
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Patient search + registration
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Patient[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [showNewPatient, setShowNewPatient] = useState(false);

  // Quick patient form
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCpf, setNewCpf] = useState('');
  const [newBirthDate, setNewBirthDate] = useState('');
  const [newDefaultPrio, setNewDefaultPrio] = useState<PriorityType>('NORMAL');
  const [newDefaultReason, setNewDefaultReason] = useState<PriorityReason>('IDOSO');

  // Ticket emission form
  const [patientName, setPatientName] = useState('');
  const [priorityType, setPriorityType] = useState<PriorityType>('NORMAL');
  const [priorityReason, setPriorityReason] = useState<PriorityReason>('IDOSO');
  const [scheduledTime, setScheduledTime] = useState('');
  const [assignedPhysioId, setAssignedPhysioId] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const res = await searchPatients(searchQuery);
        if (active) setSearchResults(res);
      } catch {
        // ignore search errors
      }
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchPatients, searchQuery]);

  const rankedWaiting = useMemo(
    () => rankWaitingTickets(snapshot.tickets, snapshot.settings, nowMs),
    [snapshot.tickets, snapshot.settings, nowMs]
  );

  const activeTickets = useMemo(
    () =>
      snapshot.tickets
        .filter((t) => t.status === 'CHAMANDO' || t.status === 'EM_ATENDIMENTO')
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    [snapshot.tickets]
  );

  const absentTickets = useMemo(
    () =>
      snapshot.tickets
        .filter((t) => t.status === 'AUSENTE')
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    [snapshot.tickets]
  );

  const handleSelectPatient = (p: Patient) => {
    setSelectedPatient(p);
    setPatientName(p.name);
    setPriorityType(p.defaultPriority);
    if (p.defaultPriorityReason) setPriorityReason(p.defaultPriorityReason);
    if (p.notes) setNotes(p.notes);
    setSearchQuery('');
  };

  const handleCreatePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setSubmitting(true);
    try {
      const created = await createPatient({
        name: newName,
        phone: newPhone || null,
        cpf: newCpf || null,
        birthDate: newBirthDate || null,
        defaultPriority: newDefaultPrio,
        defaultPriorityReason: newDefaultPrio === 'PRIORITARIO' ? newDefaultReason : null,
      });
      handleSelectPatient(created);
      setShowNewPatient(false);
      setNewName('');
      setNewPhone('');
      setNewCpf('');
      setNewBirthDate('');
      pushToast('success', `Paciente ${created.name} cadastrado.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Erro ao cadastrar paciente.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientName.trim()) {
      pushToast('error', 'Informe o nome do paciente.');
      return;
    }
    setSubmitting(true);
    try {
      let schedIso: string | null = null;
      if (priorityType === 'AGENDADO' && scheduledTime) {
        const [hh, mm] = scheduledTime.split(':').map(Number);
        const dt = new Date();
        dt.setHours(hh, mm, 0, 0);
        schedIso = dt.toISOString();
      }

      const ticket = await emitTicket({
        patientId: selectedPatient?.id ?? null,
        patientName: patientName.trim(),
        priorityType,
        priorityReason:
          priorityType === 'PRIORITARIO'
            ? priorityReason
            : priorityType === 'AGENDADO'
              ? 'AGENDADO'
              : null,
        scheduledTime: schedIso,
        assignedPhysioId: assignedPhysioId || null,
        notes: notes.trim() || null,
      });

      pushToast('success', `Senha ${ticket.code} emitida para ${ticket.patientName}!`);
      setSelectedPatient(null);
      setPatientName('');
      setPriorityType('NORMAL');
      setScheduledTime('');
      setAssignedPhysioId('');
      setNotes('');
      setTab('WAITING');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Erro ao emitir senha.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Fast Patient Registration & Ticket Emission */}
      <section className="lg:col-span-5 space-y-5">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <TicketPlus className="w-5 h-5 text-teal-600" />
              Emitir Nova Senha
            </h2>
            <button
              type="button"
              onClick={() => setShowNewPatient((v) => !v)}
              className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-teal-50 text-teal-700 hover:bg-teal-100 transition cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {showNewPatient ? 'Fechar Cadastro' : 'Cadastro Rápido'}
            </button>
          </div>

          {showNewPatient && (
            <form
              onSubmit={handleCreatePatient}
              className="p-4 rounded-xl bg-teal-50/70 border border-teal-200 space-y-3"
            >
              <div className="text-xs font-bold uppercase tracking-wider text-teal-800">
                Novo Paciente
              </div>
              <input
                type="text"
                required
                placeholder="Nome completo *"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Telefone / WhatsApp"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="CPF (opcional)"
                  value={newCpf}
                  onChange={(e) => setNewCpf(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">Nascimento</label>
                  <input
                    type="date"
                    value={newBirthDate}
                    onChange={(e) => setNewBirthDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">Perfil Padrão</label>
                  <select
                    value={newDefaultPrio}
                    onChange={(e) => setNewDefaultPrio(e.target.value as PriorityType)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  >
                    <option value="NORMAL">Normal</option>
                    <option value="PRIORITARIO">Prioritário</option>
                    <option value="AGENDADO">Agendado</option>
                  </select>
                </div>
              </div>
              {newDefaultPrio === 'PRIORITARIO' && (
                <select
                  value={newDefaultReason}
                  onChange={(e) => setNewDefaultReason(e.target.value as PriorityReason)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="IDOSO">Idoso (60+)</option>
                  <option value="GESTANTE">Gestante</option>
                  <option value="PCD">Pessoa com Deficiência</option>
                  <option value="LACTANTE">Lactante</option>
                  <option value="CRIANCA_COLO">Criança de Colo</option>
                  <option value="OUTRO">Outro Prioritário</option>
                </select>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="w-full bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold py-2 rounded-lg cursor-pointer"
              >
                Salvar e Selecionar Paciente
              </button>
            </form>
          )}

          {/* Quick Patient Search */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar paciente por nome, CPF ou telefone..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            {searchQuery.trim() && searchResults.length > 0 && (
              <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-48 overflow-y-auto">
                {searchResults.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPatient(p)}
                    className="w-full text-left px-3 py-2 hover:bg-teal-50 border-b border-slate-100 last:border-b-0 flex items-center justify-between cursor-pointer"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-800">{p.name}</div>
                      <div className="text-xs text-slate-500">
                        {p.phone || 'Sem telefone'} {p.cpf ? `• ${p.cpf}` : ''}
                      </div>
                    </div>
                    <span className={`text-[11px] px-2 py-0.5 rounded-full border ${priorityBadgeClass(p.defaultPriority)}`}>
                      {PRIORITY_LABELS[p.defaultPriority]}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={handleEmitTicket} className="space-y-3.5 pt-1">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-sm font-medium text-slate-700">Nome do Paciente *</label>
                {selectedPatient && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPatient(null);
                      setPatientName('');
                    }}
                    className="text-xs text-teal-600 hover:underline cursor-pointer"
                  >
                    Limpar vínculo
                  </button>
                )}
              </div>
              <input
                type="text"
                required
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                placeholder="Digite ou selecione na busca acima"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Tipo de Atendimento</label>
              <div className="grid grid-cols-3 gap-2">
                {(['NORMAL', 'PRIORITARIO', 'AGENDADO'] as PriorityType[]).map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    onClick={() => setPriorityType(pt)}
                    className={`py-2 px-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                      priorityType === pt
                        ? 'border-teal-600 bg-teal-600 text-white shadow-sm'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {PRIORITY_LABELS[pt]}
                  </button>
                ))}
              </div>
            </div>

            {priorityType === 'PRIORITARIO' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Motivo da Prioridade Legal</label>
                <select
                  value={priorityReason}
                  onChange={(e) => setPriorityReason(e.target.value as PriorityReason)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="IDOSO">Idoso (60+)</option>
                  <option value="GESTANTE">Gestante</option>
                  <option value="PCD">Pessoa com Deficiência (PCD)</option>
                  <option value="LACTANTE">Lactante</option>
                  <option value="CRIANCA_COLO">Criança de Colo</option>
                  <option value="OUTRO">Outro Prioritário</option>
                </select>
              </div>
            )}

            {priorityType === 'AGENDADO' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Horário Agendado (entra com prioridade próximo ao horário)
                </label>
                <input
                  type="time"
                  value={scheduledTime}
                  onChange={(e) => setScheduledTime(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Fisioterapeuta (Fila Híbrida — opcional)
              </label>
              <select
                value={assignedPhysioId}
                onChange={(e) => setAssignedPhysioId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Fila Geral (Qualquer fisioterapeuta disponível)</option>
                {snapshot.physios.map((ph) => (
                  <option key={ph.id} value={ph.id}>
                    {ph.name} {ph.specialty ? `(${ph.specialty})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Observações (opcional)</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: Trazer exame de ressonância, sala térrea..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white font-semibold py-2.5 rounded-xl shadow-sm transition cursor-pointer"
            >
              {submitting ? 'Emitindo...' : 'Emitir Senha e Adicionar à Fila'}
            </button>
          </form>
        </div>
      </section>

      {/* Right: Live Queue Control & Absent Reactivation */}
      <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 mb-4">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTab('WAITING')}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition cursor-pointer ${
                tab === 'WAITING' ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Aguardando ({rankedWaiting.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('ACTIVE')}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition cursor-pointer ${
                tab === 'ACTIVE' ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Em Chamada / Sala ({activeTickets.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('ABSENT')}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition cursor-pointer ${
                tab === 'ABSENT' ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Ausentes ({absentTickets.length})
            </button>
          </div>
          <div className="text-xs text-slate-500">
            Alternância anti-espera: {snapshot.settings.consecutivePriorityCalls}/{snapshot.settings.priorityQuotaBeforeNormal}
          </div>
        </div>

        {tab === 'WAITING' && (
          <div className="space-y-2.5 flex-1">
            {rankedWaiting.length === 0 ? (
              <div className="py-16 text-center text-slate-400 text-sm">
                Nenhum paciente aguardando na fila.
              </div>
            ) : (
              rankedWaiting.map((item, index) => {
                const { ticket, waitMinutes, isStarvationBoosted, isAged } = item;
                return (
                  <div
                    key={ticket.id}
                    className="rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3 hover:border-teal-300 transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 font-bold text-sm flex items-center justify-center shrink-0">
                        {index + 1}º
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-base text-slate-900">{ticket.code}</span>
                          <span className="font-semibold text-slate-800 truncate">{ticket.patientName}</span>
                          <span className={`text-[11px] px-2 py-0.5 rounded-full border font-medium ${priorityBadgeClass(ticket.priorityType)}`}>
                            {PRIORITY_LABELS[ticket.priorityType]}
                            {ticket.priorityReason && ticket.priorityType === 'PRIORITARIO'
                              ? ` • ${PRIORITY_REASON_LABELS[ticket.priorityReason]}`
                              : ''}
                          </span>
                          {ticket.manualOrder !== null && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 font-semibold">
                              Ordem Manual
                            </span>
                          )}
                          {isStarvationBoosted && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">
                              Rodízio Anti-Espera
                            </span>
                          )}
                          {isAged && !isStarvationBoosted && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                              Espera Prolongada
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-3 mt-1">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            {Math.round(waitMinutes)} min aguardando
                          </span>
                          {ticket.scheduledTime && (
                            <span>Agendado: {formatTimeShort(ticket.scheduledTime)}</span>
                          )}
                          <span>
                            {ticket.assignedPhysioName ? `Prof.: ${ticket.assignedPhysioName}` : 'Fila Geral'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void reorderTicket(ticket.id, 'TOP')}
                        title="Mover para o topo"
                        className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                      >
                        <ArrowUpToLine className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void reorderTicket(ticket.id, 'UP')}
                        title="Subir na fila"
                        className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void reorderTicket(ticket.id, 'DOWN')}
                        title="Descer na fila"
                        className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void cancelTicket(ticket.id)}
                        title="Cancelar senha"
                        className="p-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-600 cursor-pointer ml-1"
                      >
                        <XCircle className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'ACTIVE' && (
          <div className="space-y-2.5 flex-1">
            {activeTickets.length === 0 ? (
              <div className="py-16 text-center text-slate-400 text-sm">
                Nenhum paciente em chamada ou atendimento neste momento.
              </div>
            ) : (
              activeTickets.map((ticket) => (
                <div
                  key={ticket.id}
                  className="rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">{ticket.code}</span>
                      <span className="font-semibold text-slate-800">{ticket.patientName}</span>
                      <span className={`text-[11px] px-2 py-0.5 rounded-full border font-medium ${statusBadgeClass(ticket.status)}`}>
                        {STATUS_LABELS[ticket.status]}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      {ticket.roomName || 'Sala'} • {ticket.calledByPhysioName || 'Fisioterapeuta'} • Chamadas:{' '}
                      {ticket.callCount}/{1 + snapshot.settings.maxRecalls}
                    </div>
                  </div>
                  {ticket.status === 'CHAMANDO' && (
                    <button
                      type="button"
                      onClick={() => void markAbsent(ticket.id)}
                      className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer"
                    >
                      Marcar Ausente
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'ABSENT' && (
          <div className="space-y-2.5 flex-1">
            {absentTickets.length === 0 ? (
              <div className="py-16 text-center text-slate-400 text-sm">
                Nenhum paciente marcado como ausente hoje.
              </div>
            ) : (
              absentTickets.map((ticket) => (
                <div
                  key={ticket.id}
                  className="rounded-xl border border-rose-200 bg-rose-50/40 p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">{ticket.code}</span>
                      <span className="font-semibold text-slate-800">{ticket.patientName}</span>
                      <span className={`text-[11px] px-2 py-0.5 rounded-full border font-medium ${priorityBadgeClass(ticket.priorityType)}`}>
                        {PRIORITY_LABELS[ticket.priorityType]}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      Chamado às {formatTimeShort(ticket.calledAt)} ({ticket.callCount} chamada(s))
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void reactivateTicket(ticket.id)}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold transition cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reativar na Fila
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </section>
    </div>
  );
};
