import React, { useEffect, useState } from 'react';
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

  if (tvKioskMode || (user && panel === 'TV')) {
    return (
      <TvPanel
        onExitTvMode={() => {
          setTvKioskMode(false);
          if (user && user.role !== 'TV') {
            setPanel(user.role === 'ADMIN' ? 'ADMIN' : user.role === 'FISIOTERAPEUTA' ? 'FISIOTERAPEUTA' : 'RECEPCAO');
          }
        }}
      />
    );
  }

  if (!user) {
    return <LoginView onOpenTvMode={() => setTvKioskMode(true)} />;
  }

  const allowedTabs: Array<{ id: ActivePanel; label: string; icon: React.ReactNode }> = [];
  if (user.role === 'ADMIN' || user.role === 'RECEPCAO') {
    allowedTabs.push({ id: 'RECEPCAO', label: 'Recepção', icon: <ClipboardList className="w-4 h-4" /> });
  }
  if (user.role === 'ADMIN' || user.role === 'FISIOTERAPEUTA') {
    allowedTabs.push({ id: 'FISIOTERAPEUTA', label: 'Fisioterapeuta', icon: <Stethoscope className="w-4 h-4" /> });
  }
  allowedTabs.push({ id: 'TV', label: 'Painel TV', icon: <Monitor className="w-4 h-4" /> });
  if (user.role === 'ADMIN') {
    allowedTabs.push({ id: 'ADMIN', label: 'Administração', icon: <BarChart3 className="w-4 h-4" /> });
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Navbar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
              <Activity className="w-5 h-5" />
            </div>
            <div className="hidden sm:block">
              <div className="font-bold text-slate-900 leading-tight">{snapshot.settings.clinicName}</div>
              <div className="text-[11px] text-slate-500">Gestão de Filas & Atendimento</div>
            </div>
          </div>

          <nav className="flex items-center gap-1 overflow-x-auto">
            {allowedTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setPanel(t.id)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition cursor-pointer ${
                  panel === t.id
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2.5">
            {/* Offline / Sync Status Pill */}
            <div
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${
                isOnline && wsConnected
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-300'
              }`}
            >
              {isOnline && wsConnected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span className="hidden md:inline">
                {isOnline && wsConnected ? 'Online' : 'Offline'}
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
                  {pendingOutbox.length} pend.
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
              className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
              title="Sair"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {panel === 'RECEPCAO' && <ReceptionPanel />}
        {panel === 'FISIOTERAPEUTA' && <PhysioPanel />}
        {panel === 'ADMIN' && <AdminPanel />}
      </main>

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm w-full px-4 sm:px-0">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`rounded-xl shadow-lg border px-4 py-3 text-sm flex items-start justify-between gap-3 ${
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
              <button type="button" onClick={() => dismissToast(t.id)} className="opacity-80 hover:opacity-100 cursor-pointer">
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
