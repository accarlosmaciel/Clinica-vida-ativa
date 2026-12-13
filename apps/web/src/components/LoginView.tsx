import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  ClipboardList,
  Lock,
  Mail,
  Monitor,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import { useClinic } from '../context/ClinicContext';

interface LoginViewProps {
  onOpenTvMode: () => void;
}

const DEMO_ACCOUNTS = [
  {
    label: 'Recepção',
    email: 'recepcao@vidaativa.com',
    pass: 'recepcao123',
    icon: ClipboardList,
  },
  {
    label: 'Dr. Rafael',
    email: 'rafael@vidaativa.com',
    pass: 'fisio123',
    icon: Stethoscope,
  },
  {
    label: 'Dra. Camila',
    email: 'camila@vidaativa.com',
    pass: 'fisio123',
    icon: Stethoscope,
  },
  {
    label: 'Admin',
    email: 'admin@vidaativa.com',
    pass: 'admin123',
    icon: BarChart3,
  },
];

export const LoginView: React.FC<LoginViewProps> = ({ onOpenTvMode }) => {
  const { login, snapshot } = useClinic();
  const [email, setEmail] = useState('recepcao@vidaativa.com');
  const [password, setPassword] = useState('recepcao123');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await login(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao entrar.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-teal-900 via-slate-900 to-emerald-950 flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden border border-teal-100">
        <div className="bg-teal-700 px-5 sm:px-6 py-5 sm:py-6 text-white">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
              <Activity className="w-6 h-6 text-teal-100" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight truncate">
                {snapshot.settings.clinicName}
              </h1>
              <p className="text-teal-100 text-xs">Sistema de Gestão de Filas e Atendimento (PWA)</p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              {error}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">E-mail de acesso</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2.5 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                placeholder="nome@vidaativa.com"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Senha</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2.5 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[46px] bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white font-semibold py-2.5 rounded-xl transition cursor-pointer shadow-xs"
          >
            {loading ? 'Entrando...' : 'Entrar no Sistema'}
          </button>

          <div className="pt-3 border-t border-slate-100">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 mb-2">
              <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
              <span>Perfis de demonstração (toque para preencher):</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => {
                const Icon = acc.icon;
                return (
                  <button
                    key={acc.email}
                    type="button"
                    onClick={() => {
                      setEmail(acc.email);
                      setPassword(acc.pass);
                    }}
                    className="text-left px-3 py-2 min-h-[46px] rounded-xl border border-slate-200 hover:border-teal-400 hover:bg-teal-50/50 transition text-xs cursor-pointer flex items-center gap-2"
                  >
                    <Icon className="w-4 h-4 text-teal-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800 truncate">{acc.label}</div>
                      <div className="text-[11px] text-slate-500 truncate">{acc.email}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={onOpenTvMode}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium transition cursor-pointer"
            >
              <Monitor className="w-4 h-4 text-teal-600" />
              Abrir Painel da TV (Sala de Espera)
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
