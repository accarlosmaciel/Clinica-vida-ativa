import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  DoorOpen,
  History,
  Maximize2,
  Megaphone,
  Minimize2,
  Stethoscope,
  Tv,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { rankWaitingTickets } from '@vida-ativa/shared';
import { useClinic } from '../context/ClinicContext';
import { PRIORITY_LABELS, formatTimeShort } from '../lib/formatters';
import { isAudioUnlocked, playClinicChime, speakTicketCall, unlockTvAudio } from '../lib/tvAudio';
import { PriorityBadge } from './ui';

interface TvPanelProps {
  onExitTvMode?: () => void;
}

export const TvPanel: React.FC<TvPanelProps> = ({ onExitTvMode }) => {
  const { snapshot, lastCalledEvent, isOnline, wsConnected } = useClinic();
  const [clock, setClock] = useState(() => new Date());
  const [audioReady, setAudioReady] = useState(() => isAudioUnlocked());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useEffect(() => {
    if (!lastCalledEvent) return;
    setPulseKey((k) => k + 1);
    const { ticket } = lastCalledEvent;
    const { tvSoundEnabled, tvVoiceEnabled, tvShowPatientName } = snapshot.settings;
    if (tvSoundEnabled) {
      void playClinicChime();
    }
    if (tvVoiceEnabled) {
      speakTicketCall({
        code: ticket.code,
        patientName: ticket.patientName,
        roomName: ticket.roomName || 'Consultório',
        showPatientName: tvShowPatientName,
      });
    }
  }, [lastCalledEvent, snapshot.settings]);

  const callingNow = useMemo(() => {
    const activeCalls = snapshot.tickets
      .filter((t) => t.status === 'CHAMANDO')
      .sort((a, b) => Date.parse(b.calledAt || b.updatedAt) - Date.parse(a.calledAt || a.updatedAt));
    return activeCalls[0] ?? null;
  }, [snapshot.tickets]);

  const recentCalls = useMemo(() => {
    return snapshot.tickets
      .filter(
        (t) =>
          t.calledAt &&
          t.id !== callingNow?.id &&
          (t.status === 'CHAMANDO' || t.status === 'EM_ATENDIMENTO' || t.status === 'FINALIZADO')
      )
      .sort((a, b) => Date.parse(b.calledAt!) - Date.parse(a.calledAt!))
      .slice(0, 5);
  }, [snapshot.tickets, callingNow?.id]);

  const nextInQueue = useMemo(() => {
    return rankWaitingTickets(snapshot.tickets, snapshot.settings).slice(0, 6);
  }, [snapshot.tickets, snapshot.settings]);

  const handleEnableAudio = async () => {
    const ok = await unlockTvAudio();
    setAudioReady(ok);
    if (ok) {
      void playClinicChime();
    }
  };

  const toggleFullscreen = async () => {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.();
    } else {
      await document.exitFullscreen?.();
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col justify-between p-3 sm:p-5 md:p-8 select-none">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3 sm:pb-4">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          {onExitTvMode && (
            <button
              onClick={onExitTvMode}
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer shrink-0"
              title="Voltar ao sistema"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="w-10 h-10 rounded-xl bg-teal-900/70 border border-teal-700/60 flex items-center justify-center shrink-0 hidden sm:flex">
            <Tv className="w-5 h-5 text-teal-300" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-2xl md:text-3xl font-bold text-teal-400 tracking-tight truncate">
              {snapshot.settings.clinicName}
            </h1>
            <p className="text-[11px] sm:text-sm text-slate-400 truncate">Painel de Chamada — Sala de Espera</p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <button
            onClick={handleEnableAudio}
            className={`flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium transition cursor-pointer ${
              audioReady
                ? 'bg-emerald-900/60 text-emerald-300 border border-emerald-700'
                : 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold animate-pulse'
            }`}
          >
            {audioReady ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            <span>{audioReady ? 'Áudio Ativo' : 'Ativar Som'}</span>
          </button>

          <button
            onClick={toggleFullscreen}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs sm:text-sm cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            <span className="hidden sm:inline">{isFullscreen ? 'Sair Tela Cheia' : 'Tela Cheia'}</span>
          </button>

          <div className="text-right pl-1 sm:pl-2">
            <div className="text-xl sm:text-2xl md:text-3xl font-mono font-bold text-white flex items-center justify-end gap-1.5">
              <Clock className="w-4 h-4 text-teal-400 hidden sm:inline" />
              {clock.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
            </div>
            <div className="text-[11px] text-slate-400 capitalize">
              {clock.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' })}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 my-4 sm:my-6 items-stretch">
        {/* Hero Called Card */}
        <section className="lg:col-span-8 flex flex-col justify-between gap-4 sm:gap-6">
          <div
            key={pulseKey}
            className={`flex-1 rounded-3xl border-2 p-5 sm:p-8 md:p-12 flex flex-col justify-between transition-all ${
              callingNow
                ? 'bg-gradient-to-br from-teal-900/90 to-slate-900 border-teal-400 tv-call-pulse'
                : 'bg-slate-900/70 border-slate-800'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="uppercase tracking-widest text-xs sm:text-sm md:text-base font-semibold text-teal-300 inline-flex items-center gap-2">
                <Megaphone className="w-4 h-4 sm:w-5 sm:h-5" />
                {callingNow ? 'Senha Chamada Agora' : 'Aguardando Próxima Chamada'}
              </span>
              {callingNow &&
                (callingNow.callCount > 1 ? (
                  <span className="px-3.5 py-1 rounded-full text-xs sm:text-sm font-bold bg-amber-400 text-slate-950">
                    Rechamada {callingNow.callCount}/{1 + snapshot.settings.maxRecalls}
                  </span>
                ) : (
                  <PriorityBadge priorityType={callingNow.priorityType} compact />
                ))}
            </div>

            {callingNow ? (
              <div className="my-4 sm:my-6 space-y-2 sm:space-y-4">
                <div className="text-5xl sm:text-7xl md:text-9xl font-black tracking-tight text-white font-mono">
                  {callingNow.code}
                </div>
                {snapshot.settings.tvShowPatientName && (
                  <div className="text-xl sm:text-3xl md:text-4xl font-semibold text-teal-100 truncate">
                    {callingNow.patientName}
                  </div>
                )}
              </div>
            ) : (
              <div className="my-10 sm:my-12 text-center text-slate-400 text-lg sm:text-2xl">
                Em breve um fisioterapeuta chamará o próximo paciente.
              </div>
            )}

            <div className="pt-4 sm:pt-6 border-t border-white/15 flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="text-[11px] sm:text-xs uppercase tracking-widest text-slate-400 mb-1 flex items-center gap-1.5">
                  <DoorOpen className="w-3.5 h-3.5 text-emerald-400" />
                  Dirigir-se para
                </div>
                <div className="text-2xl sm:text-4xl md:text-5xl font-extrabold text-emerald-300">
                  {callingNow?.roomName || '---'}
                </div>
              </div>
              {callingNow?.calledByPhysioName && (
                <div className="text-left sm:text-right">
                  <div className="text-[11px] sm:text-xs uppercase tracking-widest text-slate-400 mb-1 flex items-center sm:justify-end gap-1.5">
                    <Stethoscope className="w-3.5 h-3.5 text-teal-400" />
                    Profissional
                  </div>
                  <div className="text-lg sm:text-2xl font-medium text-slate-200">
                    {callingNow.calledByPhysioName}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Upcoming Queue Strip */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs sm:text-sm uppercase tracking-wider font-semibold text-slate-300">
                Próximas Senhas na Fila
              </h2>
              <span className="text-xs text-slate-400">{nextInQueue.length} exibida(s)</span>
            </div>
            {nextInQueue.length === 0 ? (
              <p className="text-slate-500 text-sm">Nenhum paciente aguardando no momento.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5 sm:gap-3">
                {nextInQueue.map(({ ticket }, idx) => (
                  <div
                    key={ticket.id}
                    className={`rounded-xl p-3 border ${
                      idx === 0
                        ? 'bg-teal-950/70 border-teal-600'
                        : 'bg-slate-800/70 border-slate-700'
                    }`}
                  >
                    <div className="text-lg sm:text-xl font-bold font-mono text-white">{ticket.code}</div>
                    <div className="text-[11px] text-teal-300 truncate">
                      {PRIORITY_LABELS[ticket.priorityType]}
                    </div>
                    {snapshot.settings.tvShowPatientName && (
                      <div className="text-xs text-slate-300 truncate mt-0.5">{ticket.patientName}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Recent History Sidebar */}
        <aside className="lg:col-span-4 bg-slate-900/90 border border-slate-800 rounded-3xl p-4 sm:p-6 flex flex-col">
          <h2 className="text-sm sm:text-base uppercase tracking-wider font-semibold text-slate-300 mb-4 flex items-center gap-2">
            <History className="w-4 h-4 text-teal-400" />
            Últimas Chamadas
          </h2>
          {recentCalls.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-slate-500 text-sm text-center py-6">
              O histórico de chamadas aparecerá aqui ao longo do expediente.
            </div>
          ) : (
            <div className="space-y-2.5 sm:space-y-3 flex-1">
              {recentCalls.map((t) => (
                <div
                  key={t.id}
                  className="rounded-2xl bg-slate-800/80 border border-slate-700 p-3.5 sm:p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xl sm:text-2xl font-bold font-mono text-teal-300">{t.code}</div>
                    {snapshot.settings.tvShowPatientName && (
                      <div className="text-sm text-slate-200 truncate">{t.patientName}</div>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-semibold text-white">{t.roomName || 'Sala'}</div>
                    <div className="text-xs text-slate-400">{formatTimeShort(t.calledAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </aside>
      </main>

      {/* Footer Status */}
      <footer className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 pt-2 border-t border-slate-900">
        <div className="flex items-center gap-2">
          {isOnline ? (
            <>
              <Wifi className="w-4 h-4 text-emerald-400" />
              <span className="text-emerald-300">
                {wsConnected ? 'Conectado em tempo real' : 'Conectado (atualização automática)'}
              </span>
            </>
          ) : (
            <>
              <WifiOff className="w-4 h-4 text-amber-400" />
              <span className="text-amber-300">Modo Offline — exibindo última fila sincronizada</span>
            </>
          )}
        </div>
        <div>Clínica Vida Ativa • Atendimento Humanizado</div>
      </footer>
    </div>
  );
};
