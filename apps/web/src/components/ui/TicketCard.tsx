import React from 'react';
import { CalendarClock, Clock, DoorOpen, Sparkles, Stethoscope, TrendingUp, UserCheck } from 'lucide-react';
import type { Ticket } from '@vida-ativa/shared';
import { formatTimeShort } from '../../lib/formatters';
import { PriorityBadge, StatusBadge, TagBadge } from './Badge';

interface TicketCardProps {
  ticket: Ticket;
  rankIndex?: number;
  waitMinutes?: number;
  isStarvationBoosted?: boolean;
  isAged?: boolean;
  isAssignedToViewer?: boolean;
  highlight?: boolean;
  showStatusBadge?: boolean;
  showRoomInfo?: boolean;
  maxCallsTotal?: number;
  actions?: React.ReactNode;
}

export const TicketCard: React.FC<TicketCardProps> = ({
  ticket,
  rankIndex,
  waitMinutes,
  isStarvationBoosted = false,
  isAged = false,
  isAssignedToViewer = false,
  highlight = false,
  showStatusBadge = false,
  showRoomInfo = false,
  maxCallsTotal,
  actions,
}) => {
  return (
    <div
      className={`rounded-2xl border p-3.5 sm:p-4 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
        ticket.status === 'AUSENTE'
          ? 'border-rose-200 bg-rose-50/40'
          : highlight
            ? 'border-teal-300 bg-teal-50/40'
            : 'border-slate-200 bg-white hover:border-teal-300'
      }`}
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        {rankIndex !== undefined && (
          <div
            className={`w-9 h-9 rounded-xl font-bold text-sm flex items-center justify-center shrink-0 ${
              rankIndex === 0 ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-600'
            }`}
          >
            {rankIndex + 1}º
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="font-mono font-black text-base text-slate-900">{ticket.code}</span>
            <span className="font-semibold text-slate-800 truncate">{ticket.patientName}</span>
            <PriorityBadge priorityType={ticket.priorityType} priorityReason={ticket.priorityReason} />
            {showStatusBadge && <StatusBadge status={ticket.status} />}
            {ticket.manualOrder !== null && (
              <TagBadge tone="purple" icon={<Sparkles className="w-2.5 h-2.5" />}>
                Ordem Manual
              </TagBadge>
            )}
            {isStarvationBoosted && (
              <TagBadge tone="emerald" icon={<TrendingUp className="w-2.5 h-2.5" />}>
                Rodízio Anti-Espera
              </TagBadge>
            )}
            {isAged && !isStarvationBoosted && (
              <TagBadge tone="amber" icon={<Clock className="w-2.5 h-2.5" />}>
                Espera Prolongada
              </TagBadge>
            )}
            {isAssignedToViewer && (
              <TagBadge tone="teal" icon={<UserCheck className="w-2.5 h-2.5" />}>
                Sua Fila
              </TagBadge>
            )}
          </div>

          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5">
            {waitMinutes !== undefined && (
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                {Math.round(waitMinutes)} min
              </span>
            )}
            {ticket.scheduledTime && (
              <span className="inline-flex items-center gap-1">
                <CalendarClock className="w-3.5 h-3.5 text-sky-500" />
                Agendado: {formatTimeShort(ticket.scheduledTime)}
              </span>
            )}
            {showRoomInfo ? (
              <span className="inline-flex items-center gap-1">
                <DoorOpen className="w-3.5 h-3.5 text-teal-600" />
                {ticket.roomName || 'Sala'} • {ticket.calledByPhysioName || 'Fisioterapeuta'}
                {maxCallsTotal ? ` • Chamadas ${ticket.callCount}/${maxCallsTotal}` : ''}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1">
                <Stethoscope className="w-3.5 h-3.5 text-slate-400" />
                {ticket.assignedPhysioName || 'Fila Geral'}
              </span>
            )}
            {ticket.status === 'AUSENTE' && ticket.calledAt && (
              <span className="inline-flex items-center gap-1 text-rose-600">
                Chamado às {formatTimeShort(ticket.calledAt)} ({ticket.callCount}x)
              </span>
            )}
          </div>
        </div>
      </div>

      {actions && (
        <div className="flex items-center justify-end gap-1.5 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
          {actions}
        </div>
      )}
    </div>
  );
};
