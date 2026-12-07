import type { PriorityReason, PriorityType, TicketStatus, UserRole } from '@vida-ativa/shared';

export const PRIORITY_LABELS: Record<PriorityType, string> = {
  PRIORITARIO: 'Prioritário',
  AGENDADO: 'Agendado',
  NORMAL: 'Normal',
};

export const PRIORITY_REASON_LABELS: Record<PriorityReason, string> = {
  IDOSO: 'Idoso (60+)',
  GESTANTE: 'Gestante',
  PCD: 'Pessoa com Deficiência',
  LACTANTE: 'Lactante',
  CRIANCA_COLO: 'Criança de Colo',
  AGENDADO: 'Horário Agendado',
  OUTRO: 'Outro Prioritário',
};

export const STATUS_LABELS: Record<TicketStatus, string> = {
  AGUARDANDO: 'Aguardando',
  CHAMANDO: 'Chamando na TV',
  EM_ATENDIMENTO: 'Em Atendimento',
  FINALIZADO: 'Finalizado',
  AUSENTE: 'Ausente',
  CANCELADO: 'Cancelado',
};

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'Administrador',
  RECEPCAO: 'Recepção',
  FISIOTERAPEUTA: 'Fisioterapeuta',
  TV: 'Painel TV',
};

export function priorityBadgeClass(priorityType: PriorityType): string {
  switch (priorityType) {
    case 'PRIORITARIO':
      return 'bg-amber-100 text-amber-800 border-amber-300';
    case 'AGENDADO':
      return 'bg-sky-100 text-sky-800 border-sky-300';
    case 'NORMAL':
    default:
      return 'bg-teal-50 text-teal-800 border-teal-200';
  }
}

export function statusBadgeClass(status: TicketStatus): string {
  switch (status) {
    case 'AGUARDANDO':
      return 'bg-slate-100 text-slate-700 border-slate-200';
    case 'CHAMANDO':
      return 'bg-amber-100 text-amber-800 border-amber-300';
    case 'EM_ATENDIMENTO':
      return 'bg-emerald-100 text-emerald-800 border-emerald-300';
    case 'FINALIZADO':
      return 'bg-teal-100 text-teal-800 border-teal-200';
    case 'AUSENTE':
      return 'bg-rose-100 text-rose-800 border-rose-300';
    case 'CANCELADO':
      return 'bg-zinc-100 text-zinc-500 border-zinc-200';
  }
}

export function formatTimeShort(iso: string | null): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export function formatElapsedSince(iso: string | null, nowMs: number): string {
  if (!iso) return '0m';
  const diffSec = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 1000));
  const min = Math.floor(diffSec / 60);
  const sec = diffSec % 60;
  if (min >= 60) {
    const hr = Math.floor(min / 60);
    return `${hr}h ${min % 60}m`;
  }
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}
