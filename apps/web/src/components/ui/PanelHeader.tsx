import React from 'react';

interface PanelHeaderProps {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}

export const PanelHeader: React.FC<PanelHeaderProps> = ({ icon, title, subtitle, right }) => (
  <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
    <div className="flex items-center gap-3 min-w-0">
      <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
        {icon}
      </div>
      <div className="min-w-0">
        <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">{title}</h2>
        {subtitle && <p className="text-xs text-slate-500 line-clamp-1">{subtitle}</p>}
      </div>
    </div>
    {right && <div className="flex flex-wrap items-center gap-2 shrink-0">{right}</div>}
  </div>
);
