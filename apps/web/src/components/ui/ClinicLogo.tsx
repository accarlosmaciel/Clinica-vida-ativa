import React from 'react';

interface ClinicLogoProps {
  size?: 'sm' | 'md' | 'lg';
  title?: string;
}

const SIZE_CLASSES: Record<NonNullable<ClinicLogoProps['size']>, string> = {
  sm: 'w-8 h-8',
  md: 'w-10 h-10',
  lg: 'w-12 h-12',
};

export const ClinicLogo: React.FC<ClinicLogoProps> = ({
  size = 'md',
  title = 'Clínica Vida Ativa',
}) => (
  <div
    title={title}
    aria-label={title}
    className={`${SIZE_CLASSES[size]} rounded-xl bg-teal-600 shadow-xs flex items-center justify-center shrink-0 select-none`}
  >
    <svg
      viewBox="0 0 128 128"
      fill="none"
      className="w-full h-full p-1.5"
      aria-hidden="true"
    >
      <path
        d="M64 20C40.804 20 22 38.804 22 62c0 20.4 14.6 37.5 34 41.2V88c-11.5-3.4-19.8-14-19.8-26.6 0-15.4 12.4-27.8 27.8-27.8s27.8 12.4 27.8 27.8c0 12.6-8.3 23.2-19.8 26.6v15.2c19.4-3.7 34-20.8 34-41.2 0-23.196-18.804-42-42-42z"
        fill="#CCFBF1"
      />
      <path d="M55 52h18v9h9v18h-9v9H55v-9h-9V61h9v-9z" fill="#FFFFFF" />
    </svg>
  </div>
);
