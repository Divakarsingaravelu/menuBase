import { cn } from '@/lib/utils';

export function BrandLogo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <svg
        width="28"
        height="28"
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        <rect width="28" height="28" rx="7" fill="var(--accent)" />
        <rect x="6" y="7" width="16" height="3" rx="1.5" fill="white" />
        <rect x="6" y="12.5" width="11" height="3" rx="1.5" fill="white" fillOpacity="0.9" />
        <circle cx="20.5" cy="14" r="1.5" fill="#FDE68A" />
        <rect x="6" y="18" width="14" height="3" rx="1.5" fill="white" fillOpacity="0.72" />
      </svg>
      <span className="font-display text-lg font-bold tracking-tight text-ink">
        MenuBase
      </span>
    </span>
  );
}
