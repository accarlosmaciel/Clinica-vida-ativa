import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Download,
  FileSpreadsheet,
  Plus,
  Settings,
  Shield,
  Users,
} from 'lucide-react';
import type { ReportsSummary, Room, TicketEvent, User, UserRole } from '@vida-ativa/shared';
import { useClinic } from '../context/ClinicContext';
import { PRIORITY_LABELS, ROLE_LABELS, formatTimeShort } from '../lib/formatters';

type AdminTab = 'REPORTS' | 'SETTINGS' | 'TEAM' | 'SECURITY';

export const AdminPanel: React.FC = () => {
  const { apiFetch, token, snapshot, refreshSnapshot, pushToast } = useClinic();
  const [subTab, setSubTab] = useState<AdminTab>('REPORTS');

  // Reports state
  const [rangeDays, setRangeDays] = useState<number>(1);
  const [summary, setSummary] = useState<ReportsSummary | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);

  // Users & Rooms state
  const [users, setUsers] = useState<User[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [events, setEvents] = useState<TicketEvent[]>([]);

  // New user form
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPass, setUPass] = useState('');
  const [uRole, setURole] = useState<UserRole>('FISIOTERAPEUTA');
  const [uSpec, setUSpec] = useState('');

  // New room form
  const [rName, setRName] = useState('');
  const [rCode, setRCode] = useState('');
  const [rDesc, setRDesc] = useState('');

  // Queue settings form
  const [cfg, setCfg] = useState(snapshot.settings);

  useEffect(() => {
    setCfg(snapshot.settings);
  }, [snapshot.settings]);

  const getDateRange = useCallback(() => {
    const to = new Date();
    const from = new Date();
    if (rangeDays === 1) {
      from.setHours(0, 0, 0, 0);
    } else {
      from.setDate(from.getDate() - rangeDays);
      from.setHours(0, 0, 0, 0);
    }
    return { from: from.toISOString(), to: to.toISOString() };
  }, [rangeDays]);

  const loadReports = useCallback(async () => {
    setLoadingReport(true);
    try {
      const { from, to } = getDateRange();
      const data = await apiFetch<ReportsSummary>(
        `/api/reports/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
      );
      setSummary(data);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Erro ao carregar relatórios.');
    } finally {
      setLoadingReport(false);
    }
  }, [apiFetch, getDateRange, pushToast]);

  const loadAdminLists = useCallback(async () => {
    try {
      const [uRes, rRes, eRes] = await Promise.all([
        apiFetch<{ users: User[] }>('/api/admin/users'),
        apiFetch<{ rooms: Room[] }>('/api/admin/rooms'),
        apiFetch<{ events: TicketEvent[] }>('/api/admin/events'),
      ]);
      setUsers(uRes.users);
      setRooms(rRes.rooms);
      setEvents(eRes.events);
    } catch {
      // ignore offline
    }
  }, [apiFetch]);

  useEffect(() => {
    if (subTab === 'REPORTS') void loadReports();
    if (subTab === 'TEAM' || subTab === 'SECURITY') void loadAdminLists();
  }, [subTab, loadReports, loadAdminLists]);

  const downloadProtectedFile = async (url: string, filename: string) => {
    try {
      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Falha ao baixar arquivo.');
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(objUrl);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Erro no download.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          clinicName: cfg.clinicName,
          maxRecalls: Number(cfg.maxRecalls),
          priorityQuotaBeforeNormal: Number(cfg.priorityQuotaBeforeNormal),
          normalAgingMinutes: Number(cfg.normalAgingMinutes),
          scheduledGraceMinutes: Number(cfg.scheduledGraceMinutes),
          tvSoundEnabled: cfg.tvSoundEnabled,
          tvVoiceEnabled: cfg.tvVoiceEnabled,
          tvShowPatientName: cfg.tvShowPatientName,
        }),
      });
      await refreshSnapshot();
      pushToast('success', 'Configurações salvas e aplicadas em tempo real.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Erro ao salvar configurações.');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          name: uName,
          email: uEmail,
          password: uPass,
          role: uRole,
          specialty: uSpec || null,
        }),
      });
      setUName('');
      setUEmail('');
      setUPass('');
      setUSpec('');
      await loadAdminLists();
      await refreshSnapshot();
      pushToast('success', 'Usuário criado com sucesso.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Erro ao criar usuário.');
    }
  };

  const handleToggleUser = async (u: User) => {
    await apiFetch(`/api/admin/users/${u.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !u.active }),
    });
    await loadAdminLists();
    await refreshSnapshot();
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/rooms', {
        method: 'POST',
        body: JSON.stringify({ name: rName, code: rCode, description: rDesc || null }),
      });
      setRName('');
      setRCode('');
      setRDesc('');
      await loadAdminLists();
      await refreshSnapshot();
      pushToast('success', 'Sala cadastrada.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Erro ao criar sala.');
    }
  };

  const handleToggleRoom = async (r: Room) => {
    await apiFetch(`/api/admin/rooms/${r.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !r.active }),
    });
    await loadAdminLists();
    await refreshSnapshot();
  };

  const maxPeak = Math.max(1, ...(summary?.peakHours.map((p) => p.total) ?? [1]));

  return (
    <div className="space-y-6">
      {/* Subnav */}
      <div className="bg-white rounded-2xl border border-slate-200 p-2 flex flex-wrap gap-2 shadow-sm">
        <button
          type="button"
          onClick={() => setSubTab('REPORTS')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
            subTab === 'REPORTS' ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          Relatórios & Produtividade
        </button>
        <button
          type="button"
          onClick={() => setSubTab('SETTINGS')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
            subTab === 'SETTINGS' ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Settings className="w-4 h-4" />
          Regras da Fila & TV
        </button>
        <button
          type="button"
          onClick={() => setSubTab('TEAM')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
            subTab === 'TEAM' ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Users className="w-4 h-4" />
          Usuários & Salas
        </button>
        <button
          type="button"
          onClick={() => setSubTab('SECURITY')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
            subTab === 'SECURITY' ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Shield className="w-4 h-4" />
          Auditoria & Backup
        </button>
      </div>

      {/* REPORTS TAB */}
      {subTab === 'REPORTS' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {[
                { label: 'Hoje', days: 1 },
                { label: 'Últimos 7 dias', days: 7 },
                { label: 'Últimos 30 dias', days: 30 },
              ].map((opt) => (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => setRangeDays(opt.days)}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-medium border cursor-pointer ${
                    rangeDays === opt.days
                      ? 'bg-teal-600 border-teal-600 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                const { from, to } = getDateRange();
                void downloadProtectedFile(
                  `/api/reports/export.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
                  `relatorio-vida-ativa-${new Date().toISOString().slice(0, 10)}.csv`
                );
              }}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-sm font-semibold text-slate-700 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              Exportar CSV
            </button>
          </div>

          {loadingReport || !summary ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">
              Carregando indicadores...
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <div className="text-xs uppercase font-semibold text-slate-500">Atendimentos Finalizados</div>
                  <div className="text-3xl font-black text-teal-700 mt-1">{summary.finishedCount}</div>
                  <div className="text-xs text-slate-500 mt-1">De {summary.totalTickets} senhas emitidas</div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <div className="text-xs uppercase font-semibold text-slate-500">Tempo Médio de Espera</div>
                  <div className="text-3xl font-black text-slate-900 mt-1">{summary.avgWaitMinutes} min</div>
                  <div className="text-xs text-slate-500 mt-1">{summary.waitingNowCount} aguardando agora</div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <div className="text-xs uppercase font-semibold text-slate-500">Duração Média da Sessão</div>
                  <div className="text-3xl font-black text-slate-900 mt-1">{summary.avgDurationMinutes} min</div>
                  <div className="text-xs text-slate-500 mt-1">Do início à finalização</div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <div className="text-xs uppercase font-semibold text-slate-500">Taxa de Ausências</div>
                  <div className="text-3xl font-black text-rose-600 mt-1">{summary.absentRatePercent}%</div>
                  <div className="text-xs text-slate-500 mt-1">{summary.absentCount} paciente(s) ausente(s)</div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Peak Hours Chart */}
                <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5">
                  <h3 className="font-bold text-slate-900 mb-4">Horários de Pico (Senhas Emitidas por Hora)</h3>
                  <div className="h-52 flex items-end gap-2 pt-4">
                    {summary.peakHours.map((h) => {
                      const heightPct = Math.round((h.total / maxPeak) * 100);
                      return (
                        <div key={h.hour} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                          <span className="text-[11px] font-semibold text-slate-600">
                            {h.total > 0 ? h.total : ''}
                          </span>
                          <div
                            className="w-full max-w-8 rounded-t-md bg-teal-500 hover:bg-teal-600 transition-all"
                            style={{ height: `${Math.max(h.total > 0 ? 10 : 3, heightPct)}%` }}
                            title={`${h.label}: ${h.total} senhas (${h.finished} finalizadas)`}
                          />
                          <span className="text-[10px] text-slate-500">{h.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Priority Breakdown */}
                <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5">
                  <h3 className="font-bold text-slate-900 mb-4">Espera por Prioridade</h3>
                  <div className="space-y-3">
                    {summary.byPriority.map((p) => (
                      <div key={p.priorityType} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                        <div>
                          <div className="font-semibold text-slate-800">{PRIORITY_LABELS[p.priorityType]}</div>
                          <div className="text-xs text-slate-500">
                            {p.total} emitidas • {p.finished} finalizadas • {p.absent} faltas
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-lg font-bold text-teal-700">{p.avgWaitMinutes} min</div>
                          <div className="text-[11px] text-slate-400">espera média</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Physio Productivity */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h3 className="font-bold text-slate-900 mb-4">Produtividade por Fisioterapeuta</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs uppercase text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-2 pr-4">Profissional</th>
                        <th className="py-2 px-4">Atendimentos Finalizados</th>
                        <th className="py-2 px-4">Ausências Registradas</th>
                        <th className="py-2 pl-4">Duração Média</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {summary.byPhysio.map((ph) => (
                        <tr key={ph.physioId}>
                          <td className="py-3 pr-4 font-semibold text-slate-800">{ph.physioName}</td>
                          <td className="py-3 px-4 font-bold text-teal-700">{ph.finishedCount}</td>
                          <td className="py-3 px-4 text-rose-600">{ph.absentCount}</td>
                          <td className="py-3 pl-4 text-slate-600">{ph.avgDurationMinutes} min</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* SETTINGS TAB */}
      {subTab === 'SETTINGS' && (
        <form onSubmit={handleSaveSettings} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-2xl space-y-5">
          <h3 className="text-lg font-bold text-slate-900">Parâmetros da Fila e Painel da TV</h3>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Nome da Clínica</label>
            <input
              type="text"
              value={cfg.clinicName}
              onChange={(e) => setCfg({ ...cfg, clinicName: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Máximo de Rechamadas na TV
              </label>
              <input
                type="number"
                min={0}
                max={5}
                value={cfg.maxRecalls}
                onChange={(e) => setCfg({ ...cfg, maxRecalls: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <p className="text-xs text-slate-500 mt-1">Padrão: 2 rechamadas (3 chamadas no total).</p>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Alternância Anti-Espera (Prioritários antes de 1 Normal)
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={cfg.priorityQuotaBeforeNormal}
                onChange={(e) => setCfg({ ...cfg, priorityQuotaBeforeNormal: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <p className="text-xs text-slate-500 mt-1">Evita que a fila normal trave em horários cheios.</p>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Promoção de Espera Normal (minutos)
              </label>
              <input
                type="number"
                min={5}
                max={180}
                value={cfg.normalAgingMinutes}
                onChange={(e) => setCfg({ ...cfg, normalAgingMinutes: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Janela do Agendado (minutos antes do horário)
              </label>
              <input
                type="number"
                min={0}
                max={60}
                value={cfg.scheduledGraceMinutes}
                onChange={(e) => setCfg({ ...cfg, scheduledGraceMinutes: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.tvSoundEnabled}
                onChange={(e) => setCfg({ ...cfg, tvSoundEnabled: e.target.checked })}
                className="rounded border-slate-300"
              />
              Ativar campainha sonora (chime) no Painel da TV
            </label>
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.tvVoiceEnabled}
                onChange={(e) => setCfg({ ...cfg, tvVoiceEnabled: e.target.checked })}
                className="rounded border-slate-300"
              />
              Ativar leitura por voz (Text-to-Speech) na TV
            </label>
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.tvShowPatientName}
                onChange={(e) => setCfg({ ...cfg, tvShowPatientName: e.target.checked })}
                className="rounded border-slate-300"
              />
              Exibir nome do paciente na TV (desmarque para exibir apenas a senha)
            </label>
          </div>

          <button
            type="submit"
            className="px-6 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-sm cursor-pointer"
          >
            Salvar Configurações
          </button>
        </form>
      )}

      {/* TEAM & ROOMS TAB */}
      {subTab === 'TEAM' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Users */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <h3 className="font-bold text-slate-900">Usuários & Fisioterapeutas</h3>
            <form onSubmit={handleCreateUser} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="text-xs font-semibold text-slate-600 uppercase">Novo Usuário</div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  placeholder="Nome"
                  value={uName}
                  onChange={(e) => setUName(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
                <input
                  required
                  type="email"
                  placeholder="E-mail"
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  type="password"
                  placeholder="Senha"
                  value={uPass}
                  onChange={(e) => setUPass(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
                <select
                  value={uRole}
                  onChange={(e) => setURole(e.target.value as UserRole)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                >
                  <option value="FISIOTERAPEUTA">Fisioterapeuta</option>
                  <option value="RECEPCAO">Recepção</option>
                  <option value="ADMIN">Admin</option>
                  <option value="TV">Painel TV</option>
                </select>
                <input
                  placeholder="Especialidade"
                  value={uSpec}
                  onChange={(e) => setUSpec(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </div>
              <button
                type="submit"
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar Usuário
              </button>
            </form>

            <div className="divide-y divide-slate-100">
              {users.map((u) => (
                <div key={u.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm text-slate-800">
                      {u.name} {!u.active && <span className="text-xs text-rose-500">(Inativo)</span>}
                    </div>
                    <div className="text-xs text-slate-500">
                      {ROLE_LABELS[u.role]} • {u.email} {u.specialty ? `• ${u.specialty}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleUser(u)}
                    className="text-xs px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                  >
                    {u.active ? 'Desativar' : 'Ativar'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Rooms */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <h3 className="font-bold text-slate-900">Salas & Consultórios</h3>
            <form onSubmit={handleCreateRoom} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="text-xs font-semibold text-slate-600 uppercase">Nova Sala</div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  placeholder="Nome (ex: Sala 04 - Neuro)"
                  value={rName}
                  onChange={(e) => setRName(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
                <input
                  required
                  placeholder="Código curto (ex: SALA 04)"
                  value={rCode}
                  onChange={(e) => setRCode(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </div>
              <input
                placeholder="Descrição (opcional)"
                value={rDesc}
                onChange={(e) => setRDesc(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
              <button
                type="submit"
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar Sala
              </button>
            </form>

            <div className="divide-y divide-slate-100">
              {rooms.map((r) => (
                <div key={r.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm text-slate-800">
                      {r.name} <span className="text-xs font-mono text-teal-700">({r.code})</span>
                    </div>
                    {r.description && <div className="text-xs text-slate-500">{r.description}</div>}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleRoom(r)}
                    className="text-xs px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                  >
                    {r.active ? 'Desativar' : 'Ativar'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECURITY & BACKUP TAB */}
      {subTab === 'SECURITY' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-bold text-slate-900">Backup Completo dos Dados</h3>
              <p className="text-xs text-slate-500">
                Exporta usuários, salas, pacientes, configurações, senhas e histórico de auditoria em JSON.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void downloadProtectedFile(
                  '/api/admin/backup',
                  `backup-vida-ativa-${new Date().toISOString().slice(0, 10)}.json`
                )
              }
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-sm cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Baixar Backup JSON
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <h3 className="font-bold text-slate-900 mb-3">Log de Auditoria de Atendimentos</h3>
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-500 uppercase border-b border-slate-200">
                  <tr>
                    <th className="py-2 pr-3">Hora</th>
                    <th className="py-2 px-3">Senha</th>
                    <th className="py-2 px-3">Ação</th>
                    <th className="py-2 px-3">Responsável</th>
                    <th className="py-2 pl-3">Detalhes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {events.map((ev) => (
                    <tr key={ev.id}>
                      <td className="py-2 pr-3 font-mono text-slate-500">{formatTimeShort(ev.createdAt)}</td>
                      <td className="py-2 px-3 font-mono font-bold text-slate-800">{ev.ticketCode}</td>
                      <td className="py-2 px-3 font-semibold text-teal-700">{ev.action}</td>
                      <td className="py-2 px-3 text-slate-700">{ev.actorName || '-'}</td>
                      <td className="py-2 pl-3 text-slate-600">{ev.details || ev.roomName || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
