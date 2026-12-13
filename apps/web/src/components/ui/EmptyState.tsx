import React from 'react';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ icon, title, description }) => (
  <div className="py-10 sm:py-14 px-4 text-center flex flex-col items-center justify-center">
    <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
      {icon}
    </div>
    <p className="text-sm font-semibold text-slate-700">{title}</p>
    {description && <p className="text-xs text-slate-500 mt-1 max-w-xs">{description}</p>}
  </div>
);
