import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  ClipboardList,
  LogOut,
  Monitor,
  RefreshCw,
  Stethoscope,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { ClinicProvider, useClinic } from './context/ClinicContext';
import { AdminPanel } from './components/AdminPanel';
import { LoginView } from './components/LoginView';
import { PhysioPanel } from './components/PhysioPanel';
import { ReceptionPanel } from './components/ReceptionPanel';
import { TvPanel } from './components/TvPanel';
import { MobileBottomNav, type NavItem } from './components/ui';
import { ROLE_LABELS } from './lib/formatters';

type ActivePanel = 'RECEPCAO' | 'FISIOTERAPEUTA' | 'TV' | 'ADMIN';

const AppShell: React.FC = () => {
  const {
    user,
    snapshot,
    isOnline,
    wsConnected,
    pendingOutbox,
    isSyncing,
    toasts,
    dismissToast,
    syncNow,
    logout,
  } = useClinic();

  const [tvKioskMode, setTvKioskMode] = useState(false);
  const [panel, setPanel] = useState<ActivePanel>('RECEPCAO');

  useEffect(() => {
    if (!user) return;
    if (user.role === 'RECEPCAO') setPanel('RECEPCAO');
    else if (user.role === 'FISIOTERAPEUTA') setPanel('FISIOTERAPEUTA');
    else if (user.role === 'TV') setPanel('TV');
    else if (user.role === 'ADMIN') setPanel('ADMIN');
  }, [user]);

  const waitingCount = useMemo(
    () => snapshot.tickets.filter((t) => t.status === 'AGUARDANDO').length,
    [snapshot.tickets]
  );

  if (tvKioskMode || (user && panel === 'TV')) {
    return (
      <TvPanel
        onExitTvMode={() => {
          setTvKioskMode(false);
          if (user && user.role !== 'TV') {
            setPanel(
              user.role === 'ADMIN'
                ? 'ADMIN'
                : user.role === 'FISIOTERAPEUTA'
                  ? 'FISIOTERAPEUTA'
                  : 'RECEPCAO'
            );
          }
        }}
      />
    );
  }

  if (!user) {
    return <LoginView onOpenTvMode={() => setTvKioskMode(true)} />;
  }

  const allowedTabs: NavItem<ActivePanel>[] = [];
  if (user.role === 'ADMIN' || user.role === 'RECEPCAO') {
    allowedTabs.push({
      id: 'RECEPCAO',
      label: 'Recepção',
      icon: <ClipboardList className="w-5 h-5 md:w-4 md:h-4" />,
      badgeCount: waitingCount,
    });
  }
  if (user.role === 'ADMIN' || user.role === 'FISIOTERAPEUTA') {
    allowedTabs.push({
      id: 'FISIOTERAPEUTA',
      label: 'Fisioterapeuta',
      mobileLabel: 'Atender',
      icon: <Stethoscope className="w-5 h-5 md:w-4 md:h-4" />,
    });
  }
  allowedTabs.push({
    id: 'TV',
    label: 'Painel TV',
    mobileLabel: 'TV',
    icon: <Monitor className="w-5 h-5 md:w-4 md:h-4" />,
  });
  if (user.role === 'ADMIN') {
    allowedTabs.push({
      id: 'ADMIN',
      label: 'Administração',
      mobileLabel: 'Admin',
      icon: <BarChart3 className="w-5 h-5 md:w-4 md:h-4" />,
    });
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Navbar */}
      <header className="bg-white/95 backdrop-blur-md border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Activity className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-sm sm:text-base text-slate-900 leading-tight truncate">
                {snapshot.settings.clinicName}
              </div>
              <div className="text-[11px] text-slate-500 hidden sm:block">
                Gestão de Filas & Atendimento
              </div>
              <div className="text-[11px] text-slate-500 sm:hidden truncate">
                {user.name}
              </div>
            </div>
          </div>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-1">
            {allowedTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setPanel(t.id)}
                className={`relative flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition cursor-pointer ${
                  panel === t.id
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                {t.badgeCount !== undefined && t.badgeCount > 0 && (
                  <span
                    className={`ml-0.5 px-1.5 py-0.2 rounded-full text-[11px] font-bold ${
                      panel === t.id ? 'bg-white/20 text-white' : 'bg-teal-100 text-teal-800'
                    }`}
                  >
                    {t.badgeCount}
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {/* Offline / Sync Status Pill */}
            <div
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-semibold border ${
                isOnline
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-300'
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">
                {isOnline ? (wsConnected ? 'Online' : 'Online (Sync)') : 'Offline'}
              </span>
              {pendingOutbox.length > 0 && (
                <button
                  type="button"
                  onClick={() => void syncNow()}
                  disabled={isSyncing}
                  className="ml-1 inline-flex items-center gap-1 underline cursor-pointer"
                  title="Sincronizar ações offline pendentes"
                >
                  <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin' : ''}`} />
                  {pendingOutbox.length}
                </button>
              )}
            </div>

            <div className="hidden md:block text-right">
              <div className="text-xs font-bold text-slate-800">{user.name}</div>
              <div className="text-[11px] text-slate-500">{ROLE_LABELS[user.role]}</div>
            </div>

            <button
              type="button"
              onClick={() => void logout()}
              className="p-2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
              title="Sair"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-24 md:pb-6">
        {panel === 'RECEPCAO' && <ReceptionPanel />}
        {panel === 'FISIOTERAPEUTA' && <PhysioPanel />}
        {panel === 'ADMIN' && <AdminPanel />}
      </main>

      {/* Mobile Bottom Navigation */}
      <MobileBottomNav items={allowedTabs} activeId={panel} onSelect={setPanel} />

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-20 md:bottom-4 right-3 left-3 sm:left-auto sm:right-4 z-50 space-y-2 sm:max-w-sm sm:w-full">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`rounded-2xl shadow-lg border px-4 py-3 text-sm flex items-start justify-between gap-3 ${
                t.kind === 'error'
                  ? 'bg-rose-600 text-white border-rose-700'
                  : t.kind === 'warning'
                    ? 'bg-amber-500 text-slate-950 border-amber-600'
                    : t.kind === 'success'
                      ? 'bg-emerald-600 text-white border-emerald-700'
                      : 'bg-slate-800 text-white border-slate-900'
              }`}
            >
              <span className="font-medium">{t.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="opacity-80 hover:opacity-100 cursor-pointer p-0.5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const App: React.FC = () => (
  <ClinicProvider>
    <AppShell />
  </ClinicProvider>
);

export default App;
