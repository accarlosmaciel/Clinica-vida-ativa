import React from 'react';

export interface NavItem<T extends string> {
  id: T;
  label: string;
  mobileLabel?: string;
  icon: React.ReactNode;
  badgeCount?: number;
}

interface MobileBottomNavProps<T extends string> {
  items: NavItem<T>[];
  activeId: T;
  onSelect: (id: T) => void;
}

export function MobileBottomNav<T extends string>({
  items,
  activeId,
  onSelect,
}: MobileBottomNavProps<T>) {
  return (
    <nav
      aria-label="Navegação principal mobile"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe shadow-[0_-4px_18px_rgba(15,23,42,0.06)]"
    >
      <div
        className="grid gap-1 px-2 pt-1.5"
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      >
        {items.map((item) => {
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[52px] rounded-xl text-[11px] font-semibold transition cursor-pointer ${
                active
                  ? 'text-teal-700 bg-teal-50/90'
                  : 'text-slate-500 active:bg-slate-100'
              }`}
            >
              <div className="relative">
                {item.icon}
                {item.badgeCount !== undefined && item.badgeCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-teal-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {item.badgeCount > 99 ? '99+' : item.badgeCount}
                  </span>
                )}
              </div>
              <span className="truncate max-w-full px-1">{item.mobileLabel || item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
