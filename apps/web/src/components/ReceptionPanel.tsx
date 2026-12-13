import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  CalendarClock,
  Clock,
  FileText,
  HeartHandshake,
  Hourglass,
  ListChecks,
  Repeat,
  RotateCcw,
  Search,
  Stethoscope,
  Ticket as TicketIcon,
  TicketPlus,
  User,
  UserPlus,
  UserX,
  XCircle,
} from 'lucide-react';
import {
  rankWaitingTickets,
  type Patient,
  type PriorityReason,
  type PriorityType,
} from '@vida-ativa/shared';
import { useClinic } from '../context/ClinicContext';
import { PRIORITY_LABELS, priorityBadgeClass } from '../lib/formatters';
import { EmptyState, StatCard, TicketCard } from './ui';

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

  const [mobileSection, setMobileSection] = useState<'EMIT' | 'QUEUE'>('EMIT');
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
      setMobileSection('QUEUE');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Erro ao emitir senha.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Compact Overview Strip */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <StatCard
          label="Aguardando"
          value={rankedWaiting.length}
          tone="teal"
          icon={<Hourglass className="w-5 h-5" />}
        />
        <StatCard
          label="Em Sala"
          value={activeTickets.length}
          tone="emerald"
          icon={<Activity className="w-5 h-5" />}
        />
        <StatCard
          label="Ausentes"
          value={absentTickets.length}
          tone="rose"
          icon={<UserX className="w-5 h-5" />}
        />
      </div>

      {/* Mobile View Switcher (visible < lg) */}
      <div className="lg:hidden bg-white rounded-2xl border border-slate-200 p-1.5 grid grid-cols-2 gap-1.5 shadow-xs">
        <button
          type="button"
          onClick={() => setMobileSection('EMIT')}
          className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
            mobileSection === 'EMIT' ? 'bg-teal-600 text-white shadow-xs' : 'text-slate-600'
          }`}
        >
          <TicketPlus className="w-4 h-4" />
          Nova Senha
        </button>
        <button
          type="button"
          onClick={() => setMobileSection('QUEUE')}
          className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
            mobileSection === 'QUEUE' ? 'bg-teal-600 text-white shadow-xs' : 'text-slate-600'
          }`}
        >
          <ListChecks className="w-4 h-4" />
          Fila ({rankedWaiting.length + activeTickets.length})
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
        {/* Left: Fast Patient Registration & Ticket Emission */}
        <section
          className={`lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 space-y-4 ${
            mobileSection === 'EMIT' ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                <TicketPlus className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-tight">
                  Emitir Nova Senha
                </h2>
                <p className="text-xs text-slate-500">Check-in e cadastro rápido</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowNewPatient((v) => !v)}
              className="min-h-[40px] whitespace-nowrap shrink-0 flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl bg-teal-50 text-teal-700 hover:bg-teal-100 transition cursor-pointer"
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              {showNewPatient ? 'Fechar' : 'Novo Paciente'}
            </button>
          </div>

          <div className="space-y-4">
            {showNewPatient && (
              <form
                onSubmit={handleCreatePatient}
                className="p-4 rounded-2xl bg-teal-50/70 border border-teal-200 space-y-3"
              >
                <div className="text-xs font-bold uppercase tracking-wider text-teal-800 flex items-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5" />
                  Cadastro Rápido de Paciente
                </div>
                <input
                  type="text"
                  required
                  placeholder="Nome completo *"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base sm:text-sm"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Telefone / WhatsApp"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base sm:text-sm"
                  />
                  <input
                    type="text"
                    placeholder="CPF (opcional)"
                    value={newCpf}
                    onChange={(e) => setNewCpf(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base sm:text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Nascimento</label>
                    <input
                      type="date"
                      value={newBirthDate}
                      onChange={(e) => setNewBirthDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Perfil Padrão</label>
                    <select
                      value={newDefaultPrio}
                      onChange={(e) => setNewDefaultPrio(e.target.value as PriorityType)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-base sm:text-sm"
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
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base sm:text-sm"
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
                  className="w-full min-h-[44px] bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold py-2.5 rounded-xl cursor-pointer"
                >
                  Salvar e Selecionar Paciente
                </button>
              </form>
            )}

            {/* Quick Patient Search */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar paciente por nome, CPF ou telefone..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              {searchQuery.trim() && searchResults.length > 0 && (
                <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-2xl shadow-xl max-h-56 overflow-y-auto">
                  {searchResults.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectPatient(p)}
                      className="w-full text-left px-3.5 py-2.5 min-h-[48px] hover:bg-teal-50 border-b border-slate-100 last:border-b-0 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-800 truncate">{p.name}</div>
                        <div className="text-xs text-slate-500 truncate">
                          {p.phone || 'Sem telefone'} {p.cpf ? `• ${p.cpf}` : ''}
                        </div>
                      </div>
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded-full border shrink-0 ${priorityBadgeClass(
                          p.defaultPriority
                        )}`}
                      >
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
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    required
                    value={patientName}
                    onChange={(e) => setPatientName(e.target.value)}
                    placeholder="Digite ou selecione na busca acima"
                    className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2.5 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Tipo de Atendimento</label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'NORMAL', label: 'Normal', icon: TicketIcon },
                      { id: 'PRIORITARIO', label: 'Prioritário', icon: HeartHandshake },
                      { id: 'AGENDADO', label: 'Agendado', icon: CalendarClock },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPriorityType(id)}
                      className={`min-h-[48px] py-2 px-2 rounded-xl border text-xs font-semibold transition cursor-pointer flex flex-col sm:flex-row items-center justify-center gap-1.5 ${
                        priorityType === id
                          ? 'border-teal-600 bg-teal-600 text-white shadow-xs'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {priorityType === 'PRIORITARIO' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Motivo da Prioridade Legal
                  </label>
                  <select
                    value={priorityReason}
                    onChange={(e) => setPriorityReason(e.target.value as PriorityReason)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base sm:text-sm"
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
                    Horário Agendado (prioridade próxima ao horário)
                  </label>
                  <div className="relative">
                    <Clock className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                    <input
                      type="time"
                      value={scheduledTime}
                      onChange={(e) => setScheduledTime(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2.5 text-base sm:text-sm"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Fisioterapeuta (Fila Híbrida — opcional)
                </label>
                <div className="relative">
                  <Stethoscope className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                  <select
                    value={assignedPhysioId}
                    onChange={(e) => setAssignedPhysioId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2.5 text-base sm:text-sm bg-white"
                  >
                    <option value="">Fila Geral (Qualquer fisioterapeuta disponível)</option>
                    {snapshot.physios.map((ph) => (
                      <option key={ph.id} value={ph.id}>
                        {ph.name} {ph.specialty ? `(${ph.specialty})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Observações (opcional)</label>
                <div className="relative">
                  <FileText className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ex: Trazer exame de ressonância, sala térrea..."
                    className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2.5 text-base sm:text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white font-semibold py-2.5 rounded-xl shadow-xs transition cursor-pointer flex items-center justify-center gap-2"
              >
                <TicketPlus className="w-4 h-4" />
                {submitting ? 'Emitindo...' : 'Emitir Senha e Adicionar à Fila'}
              </button>
            </form>
          </div>
        </section>

        {/* Right: Live Queue Control & Absent Reactivation */}
        <section
          className={`lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 flex flex-col ${
            mobileSection === 'QUEUE' ? 'block' : 'hidden lg:flex'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5 mb-4">
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setTab('WAITING')}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 ${
                  tab === 'WAITING'
                    ? 'bg-teal-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Hourglass className="w-3.5 h-3.5" />
                Aguardando ({rankedWaiting.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('ACTIVE')}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 ${
                  tab === 'ACTIVE'
                    ? 'bg-teal-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                Em Sala ({activeTickets.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('ABSENT')}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 ${
                  tab === 'ABSENT'
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <UserX className="w-3.5 h-3.5" />
                Ausentes ({absentTickets.length})
              </button>
            </div>
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 bg-slate-100 px-2.5 py-1 rounded-full">
              <Repeat className="w-3.5 h-3.5 text-teal-600" />
              Rodízio anti-espera: {snapshot.settings.consecutivePriorityCalls}/
              {snapshot.settings.priorityQuotaBeforeNormal}
            </div>
          </div>

          {tab === 'WAITING' && (
            <div className="space-y-2.5 flex-1">
              {rankedWaiting.length === 0 ? (
                <EmptyState
                  icon={<Hourglass className="w-6 h-6" />}
                  title="Nenhum paciente aguardando"
                  description="Emita uma nova senha para iniciar a fila de atendimento."
                />
              ) : (
                rankedWaiting.map((item, index) => (
                  <TicketCard
                    key={item.ticket.id}
                    ticket={item.ticket}
                    rankIndex={index}
                    waitMinutes={item.waitMinutes}
                    isStarvationBoosted={item.isStarvationBoosted}
                    isAged={item.isAged}
                    actions={
                      <>
                        <button
                          type="button"
                          onClick={() => void reorderTicket(item.ticket.id, 'TOP')}
                          title="Mover para o topo"
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                        >
                          <ArrowUpToLine className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void reorderTicket(item.ticket.id, 'UP')}
                          title="Subir na fila"
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void reorderTicket(item.ticket.id, 'DOWN')}
                          title="Descer na fila"
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void cancelTicket(item.ticket.id)}
                          title="Cancelar senha"
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-rose-200 hover:bg-rose-50 text-rose-600 cursor-pointer ml-0.5"
                        >
                          <XCircle className="w-4 h-4" />
                        </button>
                      </>
                    }
                  />
                ))
              )}
            </div>
          )}

          {tab === 'ACTIVE' && (
            <div className="space-y-2.5 flex-1">
              {activeTickets.length === 0 ? (
                <EmptyState
                  icon={<Activity className="w-6 h-6" />}
                  title="Nenhum paciente em chamada ou sala"
                  description="Os atendimentos chamados pelos fisioterapeutas aparecerão aqui."
                />
              ) : (
                activeTickets.map((ticket) => (
                  <TicketCard
                    key={ticket.id}
                    ticket={ticket}
                    showStatusBadge
                    showRoomInfo
                    maxCallsTotal={1 + snapshot.settings.maxRecalls}
                    actions={
                      ticket.status === 'CHAMANDO' ? (
                        <button
                          type="button"
                          onClick={() => void markAbsent(ticket.id)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer flex items-center gap-1.5"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          Marcar Ausente
                        </button>
                      ) : undefined
                    }
                  />
                ))
              )}
            </div>
          )}

          {tab === 'ABSENT' && (
            <div className="space-y-2.5 flex-1">
              {absentTickets.length === 0 ? (
                <EmptyState
                  icon={<UserX className="w-6 h-6" />}
                  title="Nenhuma ausência registrada"
                  description="Pacientes que não responderem ao chamado na TV aparecem aqui para reativação."
                />
              ) : (
                absentTickets.map((ticket) => (
                  <TicketCard
                    key={ticket.id}
                    ticket={ticket}
                    showStatusBadge
                    actions={
                      <button
                        type="button"
                        onClick={() => void reactivateTicket(ticket.id)}
                        className="min-h-[40px] flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold transition cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reativar na Fila
                      </button>
                    }
                  />
                ))
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
