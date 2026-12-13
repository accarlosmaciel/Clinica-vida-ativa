import React from 'react';
import {
  Activity,
  CalendarClock,
  CheckCircle2,
  HeartHandshake,
  Hourglass,
  Megaphone,
  Ticket as TicketIcon,
  UserX,
  XCircle,
} from 'lucide-react';
import type { PriorityReason, PriorityType, TicketStatus } from '@vida-ativa/shared';
import {
  PRIORITY_LABELS,
  PRIORITY_REASON_LABELS,
  STATUS_LABELS,
  priorityBadgeClass,
  statusBadgeClass,
} from '../../lib/formatters';

interface PriorityBadgeProps {
  priorityType: PriorityType;
  priorityReason?: PriorityReason | null;
  compact?: boolean;
}

export const PriorityBadge: React.FC<PriorityBadgeProps> = ({
  priorityType,
  priorityReason,
  compact = false,
}) => {
  const Icon =
    priorityType === 'PRIORITARIO'
      ? HeartHandshake
      : priorityType === 'AGENDADO'
        ? CalendarClock
        : TicketIcon;

  return (
    <span
      className={`inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full border font-semibold ${priorityBadgeClass(
        priorityType
      )}`}
    >
      <Icon className="w-3 h-3 shrink-0" />
      <span>
        {PRIORITY_LABELS[priorityType]}
        {!compact && priorityReason && priorityType === 'PRIORITARIO'
          ? ` • ${PRIORITY_REASON_LABELS[priorityReason]}`
          : ''}
      </span>
    </span>
  );
};

interface StatusBadgeProps {
  status: TicketStatus;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status }) => {
  const Icon =
    status === 'AGUARDANDO'
      ? Hourglass
      : status === 'CHAMANDO'
        ? Megaphone
        : status === 'EM_ATENDIMENTO'
          ? Activity
          : status === 'FINALIZADO'
            ? CheckCircle2
            : status === 'AUSENTE'
              ? UserX
              : XCircle;

  return (
    <span
      className={`inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full border font-semibold ${statusBadgeClass(
        status
      )}`}
    >
      <Icon className="w-3 h-3 shrink-0" />
      <span>{STATUS_LABELS[status]}</span>
    </span>
  );
};

interface TagBadgeProps {
  tone?: 'purple' | 'emerald' | 'amber' | 'slate' | 'teal';
  icon?: React.ReactNode;
  children: React.ReactNode;
}

const TONE_MAP: Record<NonNullable<TagBadgeProps['tone']>, string> = {
  purple: 'bg-purple-100 text-purple-800 border-purple-200',
  emerald: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  amber: 'bg-amber-100 text-amber-800 border-amber-200',
  slate: 'bg-slate-100 text-slate-700 border-slate-200',
  teal: 'bg-teal-100 text-teal-800 border-teal-200',
};

export const TagBadge: React.FC<TagBadgeProps> = ({ tone = 'slate', icon, children }) => (
  <span
    className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border font-semibold ${TONE_MAP[tone]}`}
  >
    {icon}
    <span>{children}</span>
  </span>
);
