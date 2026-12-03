import type { ButtonHTMLAttributes, ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Inbox,
  Loader2,
  RefreshCw,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import type { DocumentStatus, DocumentType, JobStatus } from '../../../types';
import {
  JOB_STATUS_META,
  STATUS_META,
  TIPO_META,
  confidenceTone,
  formatPercent,
  statusMeta,
  tipoMeta,
  type Tone,
} from '../lib/format';

export type ToastTone = 'success' | 'error' | 'info' | 'warning';
export type NotifyFn = (message: string, tone?: ToastTone) => void;

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'success' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  icon?: LucideIcon;
  loading?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  loading = false,
  children,
  className = '',
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  const iconOnly = !children;
  return (
    <button
      type={type}
      className={`btn btn-${variant} btn-${size}${iconOnly ? ' btn-icon' : ''} ${className}`.trim()}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Loader2 size={16} className="spin" aria-hidden /> : Icon ? <Icon size={16} aria-hidden /> : null}
      {children}
    </button>
  );
}

export function Badge({
  tone = 'neutral',
  children,
  dot = false,
  className = '',
  testId,
}: {
  tone?: Tone;
  children: ReactNode;
  dot?: boolean;
  className?: string;
  testId?: string;
}) {
  return (
    <span className={`badge badge-${tone} ${className}`.trim()} data-testid={testId}>
      {dot ? <span className="badge-dot" aria-hidden /> : null}
      {children}
    </span>
  );
}

export function StatusBadge({ status, testId }: { status: DocumentStatus | string; testId?: string }) {
  const meta = statusMeta(status);
  return (
    <Badge tone={meta.tone} dot testId={testId}>
      {meta.label}
    </Badge>
  );
}

export function TipoBadge({ tipo }: { tipo: DocumentType | string }) {
  const meta = tipoMeta(tipo);
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

export function ConfidenceBadge({ value, testId }: { value: number | string | null | undefined; testId?: string }) {
  return (
    <Badge tone={confidenceTone(value)} testId={testId}>
      {formatPercent(value)}
    </Badge>
  );
}

export function JobStatusBadge({ status }: { status: JobStatus | string }) {
  const meta = JOB_STATUS_META[status as JobStatus] ?? { label: status, tone: 'neutral' as Tone };
  return (
    <Badge tone={meta.tone} dot>
      {meta.label}
    </Badge>
  );
}

export function Card({
  title,
  description,
  action,
  children,
  className = '',
  bodyClassName = '',
  testId,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  testId?: string;
}) {
  return (
    <section className={`card ${className}`.trim()} data-testid={testId}>
      {title || description || action ? (
        <header className="card-head">
          <div>
            {title ? <h2 className="card-title">{title}</h2> : null}
            {description ? <p className="card-description">{description}</p> : null}
          </div>
          {action ? <div className="card-action">{action}</div> : null}
        </header>
      ) : null}
      <div className={`card-body ${bodyClassName}`.trim()}>{children}</div>
    </section>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div className="page-head-copy">
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </div>
  );
}

const NOTE_ICON = {
  info: Info,
  warning: AlertTriangle,
  danger: AlertCircle,
  success: CheckCircle2,
};

export function InlineNote({
  tone = 'info',
  title,
  children,
  action,
  testId,
}: {
  tone?: 'info' | 'warning' | 'danger' | 'success';
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  testId?: string;
}) {
  const Icon = NOTE_ICON[tone];
  return (
    <div className={`inline-note inline-note-${tone}`} role={tone === 'danger' ? 'alert' : 'note'} data-testid={testId}>
      <Icon size={17} aria-hidden className="inline-note-icon" />
      <div className="inline-note-copy">
        {title ? <strong>{title}</strong> : null}
        {children ? <div>{children}</div> : null}
      </div>
      {action ? <div className="inline-note-action">{action}</div> : null}
    </div>
  );
}

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  testId,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  testId?: string;
}) {
  return (
    <div className="empty-state" data-testid={testId}>
      <div className="empty-icon">
        <Icon size={22} aria-hidden />
      </div>
      <h3>{title}</h3>
      {description ? <p>{description}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = 'Não foi possível carregar os dados',
  message,
  onRetry,
  retryLabel = 'Tentar novamente',
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div className="error-state" role="alert" data-testid="error-state">
      <div className="error-icon">
        <AlertTriangle size={22} aria-hidden />
      </div>
      <div className="error-copy">
        <h3>{title}</h3>
        <p>{message}</p>
      </div>
      {onRetry ? (
        <Button variant="secondary" icon={RefreshCw} onClick={onRetry}>
          {retryLabel}
        </Button>
      ) : null}
    </div>
  );
}

export function Skeleton({ className = '', width, height }: { className?: string; width?: string; height?: string }) {
  return <span className={`skeleton ${className}`.trim()} style={{ width, height }} aria-hidden />;
}

export function TableSkeleton({ rows = 6, columns = 5 }: { rows?: number; columns?: number }) {
  return (
    <div className="table-skeleton" role="status" aria-label="Carregando dados">
      <div className="table-skeleton-head">
        {Array.from({ length: columns }).map((_, index) => (
          <Skeleton key={index} height="10px" width="60%" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <div className="table-skeleton-row" key={rowIndex}>
          {Array.from({ length: columns }).map((_, columnIndex) => (
            <Skeleton key={columnIndex} height="12px" width={columnIndex === 0 ? '86%' : '64%'} />
          ))}
        </div>
      ))}
    </div>
  );
}

const TOAST_ICON: Record<ToastTone, LucideIcon> = {
  success: CheckCircle2,
  error: XCircle,
  info: Info,
  warning: AlertTriangle,
};

export function ToastViewport({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: number) => void }) {
  return (
    <div className="toast-viewport" aria-live="polite" aria-atomic="false">
      {items.map((item) => {
        const Icon = TOAST_ICON[item.tone];
        return (
          <div className={`toast toast-${item.tone}`} key={item.id} role="status">
            <Icon size={18} aria-hidden className="toast-icon" />
            <p>{item.message}</p>
            <button type="button" className="toast-close" onClick={() => onDismiss(item.id)} aria-label="Fechar aviso">
              <X size={15} aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export { STATUS_META, TIPO_META };
