import React from 'react';

interface StatCardProps {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon: React.ReactNode;
  tone?: 'teal' | 'slate' | 'emerald' | 'rose' | 'amber';
}

const ICON_BG: Record<NonNullable<StatCardProps['tone']>, string> = {
  teal: 'bg-teal-50 text-teal-700',
  slate: 'bg-slate-100 text-slate-700',
  emerald: 'bg-emerald-50 text-emerald-700',
  rose: 'bg-rose-50 text-rose-600',
  amber: 'bg-amber-50 text-amber-700',
};

const VALUE_COLOR: Record<NonNullable<StatCardProps['tone']>, string> = {
  teal: 'text-teal-700',
  slate: 'text-slate-900',
  emerald: 'text-emerald-700',
  rose: 'text-rose-600',
  amber: 'text-amber-700',
};

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  hint,
  icon,
  tone = 'slate',
}) => (
  <div className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-5 shadow-xs flex flex-col-reverse sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-3">
    <div className="min-w-0">
      <div className="text-[10px] sm:text-[11px] uppercase tracking-wider font-semibold text-slate-500 truncate">
        {label}
      </div>
      <div className={`text-xl sm:text-3xl font-black mt-0.5 sm:mt-1 ${VALUE_COLOR[tone]}`}>{value}</div>
      {hint && <div className="text-[11px] sm:text-xs text-slate-500 mt-0.5 sm:mt-1 truncate">{hint}</div>}
    </div>
    <div className={`w-8 h-8 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 ${ICON_BG[tone]}`}>
      {icon}
    </div>
  </div>
);
