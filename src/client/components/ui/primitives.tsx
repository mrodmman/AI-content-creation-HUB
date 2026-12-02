import React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2, X } from 'lucide-react';
import type { JobStatus, TelegramDeliveryStatus } from '../../../shared/types';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/70 disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none',
  {
    variants: {
      variant: {
        primary: 'studio-accent-btn text-white font-semibold',
        secondary:
          'bg-[#1a2030] hover:bg-[#232b40] text-slate-100 border border-slate-700/60',
        ghost: 'hover:bg-white/[0.06] text-slate-300 hover:text-white',
        outline:
          'border border-slate-700/70 bg-transparent hover:bg-white/[0.05] text-slate-200',
        danger:
          'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30',
      },
      size: {
        xs: 'h-7 px-2.5 text-xs',
        sm: 'h-8 px-3 text-xs',
        md: 'h-9.5 px-4 text-sm',
        lg: 'h-11 px-5 text-sm',
        icon: 'h-9 w-9 p-0',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  loading?: boolean;
}

export function Button({
  className,
  variant,
  size,
  loading,
  disabled,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'w-full rounded-lg border border-slate-700/65 bg-[#0c0f17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 transition-colors focus:border-violet-500/70 focus:outline-none focus:ring-2 focus:ring-violet-500/20 disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({
  className,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        'w-full rounded-lg border border-slate-700/65 bg-[#0c0f17] px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 transition-colors focus:border-violet-500/70 focus:outline-none focus:ring-2 focus:ring-violet-500/20 disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export function Select({
  className,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'w-full rounded-lg border border-slate-700/65 bg-[#0c0f17] px-3 py-2 text-sm text-slate-100 transition-colors focus:border-violet-500/70 focus:outline-none focus:ring-2 focus:ring-violet-500/20 disabled:opacity-50',
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function Switch({
  checked,
  onCheckedChange,
  disabled,
  id,
}: {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  disabled?: boolean;
  id?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-5.5 w-10 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 disabled:opacity-50',
        checked ? 'bg-gradient-to-r from-violet-600 to-blue-500' : 'bg-slate-700/80',
      )}
    >
      <span
        className={cn(
          'inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform',
          checked ? 'translate-x-5' : 'translate-x-0.5',
        )}
      />
    </button>
  );
}

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'violet' | 'blue' | 'emerald' | 'amber' | 'rose';
  className?: string;
}) {
  const tones = {
    neutral: 'bg-slate-800/90 text-slate-300 border-slate-700/60',
    violet: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    blue: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    amber: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    rose: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium tracking-wide',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function JobStatusBadge({ status }: { status: JobStatus }) {
  const map: Record<JobStatus, { label: string; tone: 'neutral' | 'blue' | 'violet' | 'emerald' | 'rose' | 'amber' }> = {
    pending: { label: 'Pending', tone: 'neutral' },
    starting: { label: 'Starting', tone: 'blue' },
    processing: { label: 'Processing', tone: 'violet' },
    succeeded: { label: 'Completed', tone: 'emerald' },
    failed: { label: 'Failed', tone: 'rose' },
    canceled: { label: 'Canceled', tone: 'amber' },
  };
  const cfg = map[status] ?? map.pending;
  const active = status === 'pending' || status === 'starting' || status === 'processing';
  return (
    <Badge tone={cfg.tone}>
      {active && <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" />}
      {cfg.label}
    </Badge>
  );
}

export function TelegramStatusBadge({ status }: { status: TelegramDeliveryStatus }) {
  const map: Record<TelegramDeliveryStatus, { label: string; tone: 'neutral' | 'emerald' | 'rose' | 'amber' }> = {
    pending: { label: 'TG Pending', tone: 'amber' },
    sent: { label: 'TG Sent', tone: 'emerald' },
    failed: { label: 'TG Failed', tone: 'rose' },
    skipped: { label: 'TG Skipped', tone: 'neutral' },
  };
  const cfg = map[status] ?? map.skipped;
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}

export function Card({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('studio-panel rounded-2xl', className)}>
      {children}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-2xl',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          'studio-panel relative flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl border border-slate-700/70',
          maxWidth,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-800/90 px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-white">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>
        <div className="overflow-y-auto p-6">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 bg-[#0d1018]/70 px-6 py-14 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-violet-500/12 text-violet-300">
        {icon}
      </div>
      <h3 className="text-base font-semibold text-slate-100">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-slate-400">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
