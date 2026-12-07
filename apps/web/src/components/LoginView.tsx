import React, { useState } from 'react';
import { Activity, Monitor, ShieldCheck } from 'lucide-react';
import { useClinic } from '../context/ClinicContext';

interface LoginViewProps {
  onOpenTvMode: () => void;
}

const DEMO_ACCOUNTS = [
  { label: 'Recepção', email: 'recepcao@vidaativa.com', pass: 'recepcao123', role: 'RECEPCAO' },
  { label: 'Dr. Rafael (Fisio)', email: 'rafael@vidaativa.com', pass: 'fisio123', role: 'FISIOTERAPEUTA' },
  { label: 'Dra. Camila (Fisio)', email: 'camila@vidaativa.com', pass: 'fisio123', role: 'FISIOTERAPEUTA' },
  { label: 'Administração', email: 'admin@vidaativa.com', pass: 'admin123', role: 'ADMIN' },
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
    <div className="min-h-screen bg-gradient-to-br from-teal-900 via-slate-900 to-emerald-950 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden border border-teal-100">
        <div className="bg-teal-700 px-6 py-6 text-white">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center">
              <Activity className="w-6 h-6 text-teal-100" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">{snapshot.settings.clinicName}</h1>
              <p className="text-teal-100 text-xs">Sistema de Gestão de Filas e Atendimento (PWA)</p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              {error}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">E-mail de acesso</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              placeholder="nome@vidaativa.com"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Senha</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white font-semibold py-2.5 rounded-lg transition cursor-pointer"
          >
            {loading ? 'Entrando...' : 'Entrar no Sistema'}
          </button>

          <div className="pt-3 border-t border-slate-100">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 mb-2">
              <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
              <span>Perfis de demonstração (preenchimento rápido):</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword(acc.pass);
                  }}
                  className="text-left px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-teal-400 hover:bg-teal-50/50 transition text-xs cursor-pointer"
                >
                  <div className="font-semibold text-slate-800">{acc.label}</div>
                  <div className="text-[11px] text-slate-500 truncate">{acc.email}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2">
            <button
              type="button"
              onClick={onOpenTvMode}
              className="w-full flex items-center justify-center gap-2 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium transition cursor-pointer"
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
