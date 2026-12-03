import type {
  DocumentStatus,
  DocumentType,
  JobStatus,
  JobType,
  TextSource,
  DocumentOrigin,
} from '../../../types';

export type Tone = 'neutral' | 'info' | 'brand' | 'success' | 'warning' | 'danger';

export interface Meta {
  label: string;
  tone: Tone;
}

export const STATUS_META: Record<DocumentStatus, Meta> = {
  pendente: { label: 'Pendente', tone: 'neutral' },
  aprovado_auto: { label: 'Aprovado automático', tone: 'success' },
  aguardando_revisao: { label: 'Aguardando revisão', tone: 'warning' },
  aprovado_humano: { label: 'Aprovado manualmente', tone: 'success' },
  rejeitado: { label: 'Rejeitado', tone: 'danger' },
  erro: { label: 'Erro', tone: 'danger' },
};

export const TIPO_META: Record<DocumentType, Meta> = {
  nfse_cg: { label: 'NFS-e Campina Grande', tone: 'brand' },
  energisa: { label: 'Energisa', tone: 'info' },
  cagepa: { label: 'CAGEPA', tone: 'info' },
  boleto: { label: 'Boleto bancário', tone: 'neutral' },
  nfe_xml: { label: 'NF-e XML', tone: 'brand' },
  pix_despesa: { label: 'Pix / despesa', tone: 'warning' },
  desconhecido: { label: 'Desconhecido', tone: 'danger' },
};

export const TIPO_SHORT: Record<DocumentType, string> = {
  nfse_cg: 'NFS-e CG',
  energisa: 'Energisa',
  cagepa: 'CAGEPA',
  boleto: 'Boleto',
  nfe_xml: 'NF-e XML',
  pix_despesa: 'Pix',
  desconhecido: 'Desconhecido',
};

export const JOB_STATUS_META: Record<JobStatus, Meta> = {
  running: { label: 'Em execução', tone: 'info' },
  completed: { label: 'Concluído', tone: 'success' },
  failed: { label: 'Falhou', tone: 'danger' },
};

export const JOB_TYPE_LABEL: Record<JobType, string> = {
  daily_ingest: 'Ingestão diária',
  manual_run: 'Execução manual',
  proof_of_concept: 'Prova de conceito',
  heartbeat: 'Heartbeat',
};

export const ORIGIN_LABEL: Record<DocumentOrigin, string> = {
  email: 'E-mail (IMAP)',
  upload: 'Upload manual',
  local_folder: 'Pasta local',
};

export const TEXT_SOURCE_LABEL: Record<TextSource, string> = {
  pdf_text: 'PDF com texto',
  ocr: 'OCR local',
  xml: 'XML',
  none: 'Sem texto extraído',
};

export function statusMeta(status: string): Meta {
  return STATUS_META[status as DocumentStatus] ?? { label: status, tone: 'neutral' };
}

export function tipoMeta(tipo: string): Meta {
  return TIPO_META[tipo as DocumentType] ?? { label: tipo, tone: 'neutral' };
}

export function tipoShort(tipo: string): string {
  return TIPO_SHORT[tipo as DocumentType] ?? tipo;
}

export function toPercent(value: number | string | null | undefined): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  const percent = numeric <= 1 ? numeric * 100 : numeric;
  return Math.max(0, Math.min(100, percent));
}

export function formatPercent(value: number | string | null | undefined, digits = 0): string {
  return `${toPercent(value).toLocaleString('pt-BR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}%`;
}

export function confidenceTone(value: number | string | null | undefined): Tone {
  const percent = toPercent(value);
  if (percent >= 90) return 'success';
  if (percent >= 75) return 'warning';
  return 'danger';
}

export function formatNumber(value: number | string | null | undefined): string {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '0';
  return numeric.toLocaleString('pt-BR');
}

export function formatDecimal(value: number | string | null | undefined, digits = 1): string {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '0';
  return numeric.toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  });
}

export function formatBRLFromCents(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(Number(cents))) return '—';
  return (Number(cents) / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

/** Valor em centavos formatado para edição, sem o símbolo R$. */
export function centsToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(Number(cents))) return '';
  return (Number(cents) / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** Converte "1.234,56", "1234.56" ou "1234" em centavos. */
export function parseCurrencyToCents(input: string | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  const clean = input.replace(/[^\d,.-]/g, '').trim();
  if (!clean || clean === '-' || clean === ',' || clean === '.') return null;

  let normalized = clean;
  if (clean.includes(',')) {
    normalized = clean.replace(/\./g, '').replace(',', '.');
  }
  const numeric = Number(normalized);
  if (!Number.isFinite(numeric)) return null;
  return Math.round(numeric * 100);
}

export function parseDecimal(input: string | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  const clean = input.replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
  if (!clean) return null;
  const numeric = Number(clean);
  return Number.isFinite(numeric) ? numeric : null;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = DATE_ONLY.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatDate(value: string | null | undefined): string {
  const date = parseDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function formatDateTime(value: string | null | undefined): string {
  const date = parseDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatShortDay(value: string | null | undefined): string {
  const date = parseDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
  }).format(date);
}

export function formatDuration(start: string | null | undefined, end: string | null | undefined): string {
  const startDate = parseDate(start);
  if (!startDate) return '—';
  const endDate = parseDate(end) ?? new Date();
  const seconds = Math.max(0, Math.round((endDate.getTime() - startDate.getTime()) / 1000));
  if (seconds < 1) return '< 1 s';
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${minutes % 60} min`;
}

export function ageLabel(value: string | null | undefined): string {
  const date = parseDate(value);
  if (!date) return '—';
  const minutes = Math.max(0, Math.round((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return `há ${days} d`;
}

export function truncate(value: string, max = 120): string {
  if (value.length <= max) return value;
  return `${value.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

export function humanizeAction(action: string): string {
  const labels: Record<string, string> = {
    aprovado: 'Aprovado',
    aprovado_humano: 'Aprovado manualmente',
    aprovado_auto: 'Aprovado automaticamente',
    rejeitado: 'Rejeitado',
    revisao: 'Enviado para revisão',
    upload: 'Upload recebido',
    extracao: 'Extração executada',
    classificacao: 'Classificado',
    erro: 'Erro registrado',
    edicao: 'Campos editados',
    exportacao: 'Exportação gerada',
    job: 'Job executado',
  };
  return labels[action] ?? action.replace(/_/g, ' ');
}

export function summarizeDetails(details: Record<string, unknown> | null | undefined): string | null {
  if (!details) return null;
  const entries = Object.entries(details);
  if (entries.length === 0) return null;
  return truncate(
    entries
      .slice(0, 5)
      .map(([key, value]) => {
        const rendered =
          value === null || value === undefined
            ? '—'
            : typeof value === 'object'
              ? JSON.stringify(value)
              : String(value);
        return `${key}: ${rendered}`;
      })
      .join(' · '),
    180,
  );
}

export function initials(value: string): string {
  const parts = value
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
