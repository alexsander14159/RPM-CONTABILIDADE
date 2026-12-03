import type {
  AuditLog,
  Cliente,
  CreateClienteInput,
  DashboardMetrics,
  Documento,
  DocumentoDetalhe,
  DocumentStatus,
  DocumentType,
  JobRun,
  ReviewApprovePayload,
  ReviewRejectPayload,
} from '../../types';

const BASE_URL = '/api';

type QueryValue = string | number | boolean | null | undefined;

function getAuthToken(): string | null {
  if (typeof sessionStorage === 'undefined') return null;
  return sessionStorage.getItem('rpa_auth_token');
}

function buildQuery(params: Record<string, QueryValue>): string {
  const pairs = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  return pairs.length ? `?${pairs.join('&')}` : '';
}

async function parseError(res: Response, path: string): Promise<string> {
  const raw = await res.text().catch(() => '');
  let detail = raw;
  if (raw) {
    try {
      const json = JSON.parse(raw) as Record<string, unknown>;
      const candidate = json.error ?? json.mensagem ?? json.message ?? json.detail;
      if (typeof candidate === 'string' && candidate.trim()) detail = candidate;
    } catch {
      // Corpo não é JSON: usa o texto puro, quando houver.
    }
  }
  if (res.status === 401 || res.status === 403) {
    return 'Sessão inválida ou sem permissão para esta operação.';
  }
  if (res.status === 404) {
    return detail.trim() || 'Recurso não encontrado.';
  }
  if (res.status >= 500) {
    return detail.trim() || 'O servidor local encontrou um erro ao processar a solicitação.';
  }
  return detail.trim() || `Erro ${res.status} ao acessar ${path}.`;
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(Object.fromEntries(
      Object.entries(init.headers ?? {}).map(([key, value]) => [key, String(value)]),
    ) as Record<string, string>),
  };
  if (init.body && !(init.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, { ...init, headers });
  } catch {
    throw new Error('Não foi possível conectar à API local. Verifique se o servidor está em execução.');
  }

  if (!res.ok) throw new Error(await parseError(res, path));

  if (res.status === 204) return undefined as T;

  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  const text = await res.text();
  return (text as unknown) as T;
}

async function requestResponse(path: string): Promise<Response> {
  const token = getAuthToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, { headers });
  } catch {
    throw new Error('Não foi possível conectar à API local. Verifique se o servidor está em execução.');
  }

  if (!res.ok) throw new Error(await parseError(res, path));
  return res;
}

/** Extrai mensagem legível de um erro de requisição (usado pelo UI e notificações). */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (typeof error === 'string' && error.trim()) return error;
  return 'Não foi possível concluir a operação. Tente novamente.';
}

/* ------------------------------------------------------------------ */
/* Normalização tolerante a payloads diretos ou embrulhados            */
/* ------------------------------------------------------------------ */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickArray<T>(payload: unknown, keys: string[]): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (isRecord(payload)) {
    for (const key of keys) {
      const value = payload[key];
      if (Array.isArray(value)) return value as T[];
    }
    if (Array.isArray(payload.data)) return payload.data as T[];
    if (Array.isArray(payload.items)) return payload.items as T[];
  }
  return [];
}

function pickObject<T>(payload: unknown, keys: string[]): T {
  if (isRecord(payload)) {
    for (const key of keys) {
      const value = payload[key];
      if (isRecord(value)) return value as T;
    }
    if (isRecord(payload.data)) return payload.data as T;
  }
  return payload as T;
}

function pickDocumento(payload: unknown): Documento {
  return pickObject<Documento>(payload, ['documento', 'data']);
}

function pickDetalhe(payload: unknown): DocumentoDetalhe {
  if (isRecord(payload)) {
    if (isRecord(payload.documento)) {
      return {
        documento: payload.documento as unknown as Documento,
        extracoes: Array.isArray(payload.extracoes) ? (payload.extracoes as DocumentoDetalhe['extracoes']) : [],
        lancamento: (payload.lancamento as DocumentoDetalhe['lancamento']) ?? null,
        historico: Array.isArray(payload.historico) ? (payload.historico as AuditLog[]) : [],
      };
    }
    if (isRecord(payload.data) && isRecord(payload.data.documento)) {
      return pickDetalhe(payload.data);
    }
    if (isRecord(payload.detalhe)) return pickDetalhe(payload.detalhe);
    if (typeof payload.id === 'string') {
      return {
        documento: payload as unknown as Documento,
        extracoes: [],
        lancamento: null,
        historico: [],
      };
    }
  }
  return { documento: payload as Documento, extracoes: [], lancamento: null, historico: [] };
}

/* ------------------------------------------------------------------ */
/* Saúde / integrações                                                 */
/* ------------------------------------------------------------------ */

export type HealthState = 'ok' | 'degraded' | 'offline' | 'unknown';

export interface HealthIntegration {
  key: string;
  label: string;
  detail: string;
  state: HealthState;
}

export interface HealthSnapshot {
  state: HealthState;
  message: string;
  version: string | null;
  uptimeSeconds: number | null;
  checkedAt: string | null;
  integrations: HealthIntegration[];
  // Campos de compatibilidade
  ok: boolean;
  servico: string;
  timestamp: string;
  cliente_id?: string;
}

export interface HealthResponse {
  ok: boolean;
  servico: string;
  timestamp: string;
  cliente_id?: string;
}

function toHealthState(value: unknown): HealthState {
  if (typeof value === 'boolean') return value ? 'ok' : 'degraded';
  if (typeof value !== 'string') return 'unknown';
  const normalized = value.trim().toLowerCase();
  if (['ok', 'up', 'online', 'connected', 'ready', 'healthy', 'operacional'].includes(normalized)) return 'ok';
  if (['degraded', 'warning', 'partial', 'atencao', 'atenção'].includes(normalized)) return 'degraded';
  if (['offline', 'down', 'error', 'erro', 'unavailable', 'indisponivel', 'indisponível'].includes(normalized)) return 'offline';
  return 'unknown';
}

function integrationEntry(
  key: string,
  label: string,
  raw: unknown,
  fallbackDetail: string,
): HealthIntegration {
  if (isRecord(raw)) {
    return {
      key,
      label,
      detail: typeof raw.detail === 'string' && raw.detail.trim() ? raw.detail : fallbackDetail,
      state: toHealthState(raw.status ?? raw.state ?? raw.ok),
    };
  }
  return {
    key,
    label,
    detail: fallbackDetail,
    state: toHealthState(raw),
  };
}

function normalizeHealth(payload: unknown): HealthSnapshot {
  const raw = isRecord(payload) ? payload : {};
  const explicitIntegrations = Array.isArray(raw.integrations)
    ? raw.integrations
    : Array.isArray(raw.integracoes)
      ? raw.integracoes
      : null;

  const integrations: HealthIntegration[] = explicitIntegrations
    ? explicitIntegrations
        .filter(isRecord)
        .map((item, index) => ({
          key: typeof item.key === 'string' ? item.key : `integration-${index}`,
          label: typeof item.label === 'string' ? item.label : `Integração ${index + 1}`,
          detail: typeof item.detail === 'string' ? item.detail : '',
          state: toHealthState(item.state ?? item.status ?? item.ok),
        }))
    : [
        integrationEntry('imap', 'E-mail (IMAP)', raw.imap, 'Caixa de entrada monitorada pelo robô.'),
        integrationEntry('database', 'Banco de dados', raw.db ?? raw.database, 'PGlite/Supabase local.'),
        integrationEntry('scheduler', 'Agendador', raw.scheduler, 'Rotina diária de triagem.'),
      ];

  const overallRaw = raw.state ?? raw.status ?? raw.ok;
  let state = toHealthState(overallRaw);
  if (state === 'unknown') {
    const states = integrations.map((item) => item.state);
    if (states.includes('offline')) state = 'degraded';
    else if (states.includes('degraded')) state = 'degraded';
    else if (states.includes('ok')) state = 'ok';
  }

  const now = new Date().toISOString();
  const timestamp =
    typeof raw.timestamp === 'string'
      ? raw.timestamp
      : typeof raw.checked_at === 'string'
        ? raw.checked_at
        : now;

  return {
    state,
    message:
      typeof raw.message === 'string' && raw.message.trim()
        ? raw.message
        : state === 'ok'
          ? 'Serviço local operacional.'
          : state === 'degraded'
            ? 'Serviço local com alertas.'
            : 'Status não informado.',
    version: typeof raw.version === 'string' ? raw.version : null,
    uptimeSeconds:
      typeof raw.uptime_seconds === 'number'
        ? raw.uptime_seconds
        : typeof raw.uptimeSeconds === 'number'
          ? raw.uptimeSeconds
          : null,
    checkedAt: timestamp,
    integrations,
    ok: state !== 'offline',
    servico: typeof raw.servico === 'string' ? raw.servico : 'triagem-contabil',
    timestamp,
    cliente_id: typeof raw.cliente_id === 'string' ? raw.cliente_id : undefined,
  };
}

export function offlineHealthSnapshot(message = 'API local indisponível.'): HealthSnapshot {
  const now = new Date().toISOString();
  return {
    state: 'offline',
    message,
    version: null,
    uptimeSeconds: null,
    checkedAt: now,
    integrations: [
      { key: 'imap', label: 'E-mail (IMAP)', detail: 'Sem contato com a API.', state: 'offline' },
      { key: 'database', label: 'Banco de dados', detail: 'Sem contato com a API.', state: 'offline' },
      { key: 'scheduler', label: 'Agendador', detail: 'Sem contato com a API.', state: 'offline' },
    ],
    ok: false,
    servico: 'offline',
    timestamp: now,
  };
}

/* ------------------------------------------------------------------ */
/* Métricas padrão                                                     */
/* ------------------------------------------------------------------ */

export const EMPTY_METRICS: DashboardMetrics = {
  total_processados: 0,
  aprovados_auto: 0,
  aprovados_humano: 0,
  aguardando_revisao: 0,
  rejeitados: 0,
  com_erro: 0,
  taxa_automacao_pct: 0,
  horas_economizadas_estimadas: 0,
  minutos_por_doc_estimado: 4,
  por_tipo: [],
  historico_diario: [],
};

export interface UploadDocumentoResult {
  documento: Documento;
  hash: string;
}

export interface PaginatedDocumentos {
  documentos: Documento[];
  total: number;
}

/* ------------------------------------------------------------------ */
/* Funções públicas                                                    */
/* ------------------------------------------------------------------ */

export function getHealth(): Promise<HealthSnapshot> {
  return requestJson<unknown>('/health').then(normalizeHealth);
}

export function getMetrics(cliente_id?: string): Promise<DashboardMetrics> {
  return requestJson<unknown>(`/metrics${buildQuery({ cliente_id })}`).then((payload) =>
    pickObject<DashboardMetrics>(payload, ['metrics', 'data']),
  );
}

export function listClientes(): Promise<Cliente[]> {
  return requestJson<unknown>('/clientes').then((payload) =>
    pickArray<Cliente>(payload, ['clientes']),
  );
}

export function createCliente(data: CreateClienteInput): Promise<Cliente> {
  return requestJson<unknown>('/clientes', {
    method: 'POST',
    body: JSON.stringify(data),
  }).then((payload) => pickObject<Cliente>(payload, ['cliente', 'data']));
}

export function updateCliente(id: string, data: Partial<CreateClienteInput & Pick<Cliente, 'ativo'>>): Promise<Cliente> {
  return requestJson<unknown>(`/clientes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }).then((payload) => pickObject<Cliente>(payload, ['cliente', 'data']));
}

export function listDocumentos(params?: {
  cliente_id?: string;
  status?: DocumentStatus;
  tipo?: DocumentType;
}): Promise<Documento[]> {
  return requestJson<unknown>(`/documentos${buildQuery({ ...params })}`).then((payload) =>
    pickArray<Documento>(payload, ['documentos']),
  );
}

export function getDocumentoDetalhe(id: string): Promise<DocumentoDetalhe> {
  return requestJson<unknown>(`/documentos/${encodeURIComponent(id)}`).then(pickDetalhe);
}

export const getDocumento = getDocumentoDetalhe;

export function getDocumentoArquivo(id: string): Promise<Response> {
  return requestResponse(`/documentos/${encodeURIComponent(id)}/arquivo`);
}

export function arquivoDocumentoUrl(id: string): string {
  return `${BASE_URL}/documentos/${encodeURIComponent(id)}/arquivo`;
}

export function uploadDocumento(file: File, cliente_id: string): Promise<UploadDocumentoResult> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('cliente_id', cliente_id);

  const token = getAuthToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  return fetch(`${BASE_URL}/documentos/upload`, {
    method: 'POST',
    headers,
    body: formData,
  }).then(async (res) => {
    if (!res.ok) throw new Error(await parseError(res, '/documentos/upload'));
    const payload = (await res.json()) as unknown;
    const documento = pickDocumento(payload);
    return {
      documento,
      hash:
        isRecord(payload) && typeof payload.hash === 'string'
          ? payload.hash
          : documento?.hash ?? '',
    };
  });
}

export function aprovarDocumento(id: string, payload: ReviewApprovePayload): Promise<Documento> {
  return requestJson<unknown>(`/documentos/${encodeURIComponent(id)}/aprovar`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }).then((result) => {
    const detail = pickDetalhe(result);
    return detail?.documento ?? pickDocumento(result);
  });
}

export function rejeitarDocumento(id: string, payload: ReviewRejectPayload): Promise<Documento> {
  return requestJson<unknown>(`/documentos/${encodeURIComponent(id)}/rejeitar`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }).then((result) => {
    const detail = pickDetalhe(result);
    return detail?.documento ?? pickDocumento(result);
  });
}

export function executarJob(cliente_id?: string): Promise<JobRun> {
  return requestJson<unknown>(`/jobs/run${buildQuery({ cliente_id })}`, { method: 'POST' }).then(
    (payload) => pickObject<JobRun>(payload, ['job', 'data']),
  );
}

export const runJob = executarJob;

export function listJobs(): Promise<JobRun[]> {
  return requestJson<unknown>('/jobs').then((payload) => pickArray<JobRun>(payload, ['jobs']));
}

export function listLogs(cliente_id?: string, limit?: number): Promise<AuditLog[]> {
  return requestJson<unknown>(`/logs${buildQuery({ cliente_id, limit })}`).then((payload) =>
    pickArray<AuditLog>(payload, ['logs']),
  );
}

export function exportExcel(params?: { cliente_id?: string; mes?: string }): Promise<Response> {
  return requestResponse(`/export/excel${buildQuery({ ...params })}`);
}

export function exportExcelUrl(cliente_id?: string, mes?: string): string {
  return `${BASE_URL}/export/excel${buildQuery({ cliente_id, mes })}`;
}

/* Alias no formato de objeto: mantém compatibilidade com telas que usam `api.*`. */
export const api = {
  health: getHealth,
  metrics: getMetrics,
  listClientes,
  createCliente,
  updateCliente,
  listDocumentos,
  getDocumento: getDocumentoDetalhe,
  getDocumentoDetalhe,
  getDocumentoArquivo,
  arquivoDocumentoUrl,
  uploadDocumento,
  aprovarDocumento,
  rejeitarDocumento,
  executarJob,
  runJob,
  listJobs,
  listLogs,
  exportExcel,
  exportExcelUrl,
};

export type { Documento, DocumentoDetalhe, DashboardMetrics, Cliente };
