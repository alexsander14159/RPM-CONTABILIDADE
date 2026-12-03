import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  FileSearch,
  FileText,
  History,
  RefreshCw,
  Search,
} from 'lucide-react';
import { validateDocumento } from '../../../validate/rules';
import type { AuditLog, Documento, DocumentoDetalhe, DocumentType, Extracao, LancamentoDados } from '../../../types';
import {
  aprovarDocumento,
  getDocumentoArquivo,
  errorMessage,
  getDocumentoDetalhe,
  listDocumentos,
  rejeitarDocumento,
} from '../api';
import {
  Badge,
  Button,
  Card,
  ConfidenceBadge,
  EmptyState,
  ErrorState,
  InlineNote,
  PageHeader,
  Skeleton,
  StatusBadge,
  TableSkeleton,
  TipoBadge,
  type NotifyFn,
} from '../components/ui';
import {
  ageLabel,
  centsToInput,
  formatDate,
  formatDateTime,
  humanizeAction,
  ORIGIN_LABEL,
  parseCurrencyToCents,
  parseDecimal,
  statusMeta,
  summarizeDetails,
  TEXT_SOURCE_LABEL,
  toPercent,
  truncate,
} from '../lib/format';
import { useAsync } from '../lib/hooks';
import type { PageKey } from '../routes';

type FieldKind = 'text' | 'currency' | 'number' | 'date' | 'textarea';

interface FieldMeta {
  label: string;
  kind: FieldKind;
  required?: boolean;
  helper?: string;
}

interface ReviewIssue {
  tone: 'danger' | 'warning' | 'info';
  title: string;
  detail: string;
}

const FIELD_META: Record<string, FieldMeta> = {
  valor_centavos: {
    label: 'Valor',
    kind: 'currency',
    required: true,
    helper: 'Valor em reais. Ex.: 1.234,56',
  },
  data_vencimento: {
    label: 'Vencimento',
    kind: 'date',
    required: true,
    helper: 'Use AAAA-MM-DD ou DD/MM/AAAA.',
  },
  competencia: { label: 'Competência', kind: 'text', helper: 'Ex.: 2026-11 ou 11/2026.' },
  emitente_nome: { label: 'Emitente', kind: 'text', required: true },
  emitente_documento: { label: 'CPF/CNPJ do emitente', kind: 'text', required: true },
  tomador_nome: { label: 'Tomador', kind: 'text' },
  tomador_documento: { label: 'CPF/CNPJ do tomador', kind: 'text' },
  numero_documento: { label: 'Número do documento', kind: 'text' },
  numero_rps: { label: 'Número do RPS', kind: 'text' },
  iss_centavos: { label: 'ISS', kind: 'currency', helper: 'Valor em reais.' },
  matricula: { label: 'Matrícula', kind: 'text' },
  consumo_kwh: { label: 'Consumo (kWh)', kind: 'number' },
  consumo_m3: { label: 'Consumo (m³)', kind: 'number' },
  linha_digitavel: { label: 'Linha digitável', kind: 'text' },
  chave_nfe: { label: 'Chave NF-e', kind: 'text' },
  observacoes: { label: 'Observações', kind: 'textarea' },
};

const FIELD_KEYS_BY_TYPE: Record<DocumentType, string[]> = {
  nfse_cg: [
    'emitente_nome',
    'emitente_documento',
    'tomador_nome',
    'tomador_documento',
    'numero_documento',
    'numero_rps',
    'valor_centavos',
    'iss_centavos',
    'data_vencimento',
    'competencia',
    'observacoes',
  ],
  energisa: [
    'emitente_nome',
    'emitente_documento',
    'matricula',
    'consumo_kwh',
    'numero_documento',
    'valor_centavos',
    'data_vencimento',
    'observacoes',
  ],
  cagepa: [
    'emitente_nome',
    'emitente_documento',
    'matricula',
    'consumo_m3',
    'numero_documento',
    'valor_centavos',
    'data_vencimento',
    'observacoes',
  ],
  boleto: [
    'emitente_nome',
    'emitente_documento',
    'linha_digitavel',
    'numero_documento',
    'valor_centavos',
    'data_vencimento',
    'observacoes',
  ],
  nfe_xml: [
    'chave_nfe',
    'emitente_nome',
    'emitente_documento',
    'tomador_nome',
    'tomador_documento',
    'numero_documento',
    'valor_centavos',
    'data_vencimento',
    'competencia',
    'observacoes',
  ],
  pix_despesa: [
    'emitente_nome',
    'emitente_documento',
    'numero_documento',
    'valor_centavos',
    'data_vencimento',
    'observacoes',
  ],
  desconhecido: [
    'emitente_nome',
    'emitente_documento',
    'numero_documento',
    'valor_centavos',
    'data_vencimento',
    'observacoes',
  ],
};

const EXTRACTION_ALIASES: Record<string, string> = {
  valor: 'valor_centavos',
  valor_total: 'valor_centavos',
  data: 'data_vencimento',
  vencimento: 'data_vencimento',
  emitente: 'emitente_nome',
  documento: 'emitente_documento',
  cnpj: 'emitente_documento',
  cpf: 'emitente_documento',
  numero: 'numero_documento',
  numero_nota: 'numero_documento',
  consumo: 'consumo_kwh',
};

function fieldLabel(key: string): string {
  return FIELD_META[key]?.label ?? key.replace(/_/g, ' ');
}

function normalizeExtractionKey(key: string): string {
  return EXTRACTION_ALIASES[key] ?? key;
}

function buildFieldKeys(tipo: DocumentType, extracoes: Extracao[]): string[] {
  const base = FIELD_KEYS_BY_TYPE[tipo] ?? FIELD_KEYS_BY_TYPE.desconhecido;
  const known = new Set(base);
  const extras: string[] = [];
  for (const extracao of extracoes) {
    const key = normalizeExtractionKey(extracao.campo);
    if (!known.has(key)) {
      known.add(key);
      extras.push(key);
    }
  }
  return [...base, ...extras];
}

function buildInitialValues(detail: DocumentoDetalhe, keys: string[]): Record<string, string> {
  const extracted = new Map<string, Extracao>();
  for (const extracao of detail.extracoes) {
    extracted.set(normalizeExtractionKey(extracao.campo), extracao);
  }
  const dados = (detail.lancamento?.dados ?? {}) as unknown as Record<string, unknown>;
  const values: Record<string, string> = {};

  for (const key of keys) {
    const extraction = extracted.get(key);
    if (extraction?.valor) {
      values[key] = key.endsWith('_centavos') 
        ? centsToInput(Number(extraction.valor)) : extraction.valor;
      continue;
    }
    const lancamentoValue = dados[key];
    if (typeof lancamentoValue === 'number') {
      values[key] = key.endsWith('_centavos') ? centsToInput(lancamentoValue) : String(lancamentoValue);
    } else if (typeof lancamentoValue === 'string') {
      values[key] = lancamentoValue;
    } else {
      values[key] = '';
    }
  }
  return values;
}

function toIsoDate(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const match = trimmed.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (match) {
    const day = match[1].padStart(2, '0');
    const month = match[2].padStart(2, '0');
    const year = match[3].length === 2 ? `20${match[3]}` : match[3];
    return `${year}-${month}-${day}`;
  }
  return trimmed;
}

function buildDadosCorrigidos(doc: Documento, values: Record<string, string>): LancamentoDados {
  const text = (key: string): string | null => {
    const value = values[key]?.trim();
    return value ? value : null;
  };
  const currency = (key: string): number | null => parseCurrencyToCents(values[key]);
  const decimal = (key: string): number | null => parseDecimal(values[key]);

  return {
    tipo: doc.tipo,
    valor_centavos: currency('valor_centavos'),
    data_vencimento: toIsoDate(values.data_vencimento ?? ''),
    competencia: text('competencia'),
    emitente_nome: text('emitente_nome'),
    emitente_documento: text('emitente_documento'),
    tomador_nome: text('tomador_nome'),
    tomador_documento: text('tomador_documento'),
    numero_documento: text('numero_documento'),
    numero_rps: text('numero_rps'),
    iss_centavos: currency('iss_centavos'),
    matricula: text('matricula'),
    consumo_kwh: decimal('consumo_kwh'),
    consumo_m3: decimal('consumo_m3'),
    linha_digitavel: text('linha_digitavel'),
    chave_nfe: text('chave_nfe'),
    observacoes: text('observacoes'),
  };
}

function buildIssues(doc: Documento, extracoes: Extracao[], values: Record<string, string>): ReviewIssue[] {
  const issues: ReviewIssue[] = [];

  if (doc.origem_texto === 'ocr') {
    issues.push({
      tone: 'info',
      title: 'PDF escaneado',
      detail: 'Confira os campos com o documento original antes de aprovar.',
    });
  }

  const dados = buildDadosCorrigidos(doc, values);
  const resultado = validateDocumento({ tipo: doc.tipo, origemTexto: doc.origem_texto, dados });
  const criticos = resultado.issues.filter((issue) => issue.critico);
  if (dados.valor_centavos === null && !criticos.some((issue) => issue.campo === 'valor_centavos')) {
    criticos.push({ campo: 'valor_centavos', codigo: 'valor_ausente', mensagem: 'Informe o valor do lançamento', critico: true });
  }
  if (criticos.length > 0) {
    issues.push({
      tone: 'danger',
      title: 'Corrija os campos antes de aprovar',
      detail: Array.from(new Set(criticos.map((issue) => `${fieldLabel(issue.campo)}: ${issue.mensagem}`))).join(' · '),
    });
  }

  const lowConfidence = extracoes
    .filter((extracao) => toPercent(extracao.confianca) < 70)
    .slice(0, 3)
    .map((extracao) => fieldLabel(normalizeExtractionKey(extracao.campo)));
  if (lowConfidence.length > 0) {
    issues.push({
      tone: 'warning',
      title: 'Campos com baixa confiança',
      detail: `${lowConfidence.join(', ')}. Compare com o documento antes de aprovar.`,
    });
  }

  return issues;
}

function DocumentViewer({ doc }: { doc: Documento }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let ativo = true;
    let criado: string | undefined;
    setUrl(undefined);
    void getDocumentoArquivo(doc.id).then((res) => res.blob()).then((blob) => {
      if (!ativo) return;
      criado = URL.createObjectURL(blob);
      setUrl(criado);
    }).catch(() => undefined);
    return () => {
      ativo = false;
      if (criado) URL.revokeObjectURL(criado);
    };
  }, [doc.id]);
  const extension = doc.nome_arquivo.split('.').pop()?.toLowerCase() ?? '';
  const isImage = ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(extension);
  const isPdf = extension === 'pdf';
  const isText = ['xml', 'txt', 'json', 'csv'].includes(extension);

  return (
    <section className={url ? "review-pane review-viewer" : "review-pane review-viewer is-unavailable"} aria-label="Documento original">
      <header className="pane-head">
        <span className="pane-title">
          <FileText size={16} aria-hidden />
          Documento original
        </span>
        {url ? (
        <a className="btn btn-ghost btn-sm" href={url} target="_blank" rel="noreferrer">
          Abrir
          <ExternalLink size={14} aria-hidden />
        </a>
        ) : null}
      </header>
      <div className="viewer-body" data-testid="review-viewer">
        {!url ? <p role="status">Arquivo original indisponível para exibição.</p> : isImage ? (
          <img className="viewer-image" src={url} alt={`Pré-visualização de ${doc.nome_arquivo}`} />
        ) : isPdf || isText ? (
          <iframe className="viewer-frame" src={url} title={`Visualização de ${doc.nome_arquivo}`} />
        ) : (
          <div className="viewer-fallback">
            <FileSearch size={30} aria-hidden />
            <p>Pré-visualização indisponível para este formato.</p>
            <a className="btn btn-secondary btn-sm" href={url} target="_blank" rel="noreferrer">
              Abrir arquivo em nova aba
              <ExternalLink size={14} aria-hidden />
            </a>
          </div>
        )}
      </div>
    </section>
  );
}

function HistoryList({ historico }: { historico: AuditLog[] }) {
  const ordered = [...historico].sort((a, b) => b.criado_em.localeCompare(a.criado_em));
  if (ordered.length === 0) {
    return (
      <p className="muted-copy">
        Nenhuma alteração registrada ainda. Aprovações, rejeições e edições aparecem aqui.
      </p>
    );
  }
  return (
    <ol className="timeline" data-testid="review-history">
      {ordered.map((entry) => (
        <li key={entry.id}>
          <span className="timeline-time">{formatDateTime(entry.criado_em)}</span>
          <span className="timeline-title">{humanizeAction(entry.acao)}</span>
          <span className="timeline-actor">{entry.ator}</span>
          {summarizeDetails(entry.detalhes) ? (
            <p className="timeline-detail">{summarizeDetails(entry.detalhes)}</p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function ReviewDetail({
  detail,
  notify,
  onReload,
  onBack,
}: {
  detail: DocumentoDetalhe;
  notify: NotifyFn;
  onReload: () => void;
  onBack: () => void;
}) {
  const doc = detail.documento;
  const fieldKeys = useMemo(() => buildFieldKeys(doc.tipo, detail.extracoes), [doc.tipo, detail.extracoes]);
  const [values, setValues] = useState<Record<string, string>>(() => buildInitialValues(detail, fieldKeys));
  const [edited, setEdited] = useState<Set<string>>(() => new Set());
  const [reviewer, setReviewer] = useState(() => window.localStorage.getItem('rpa.revisor') ?? 'Revisor');
  const [observacoes, setObservacoes] = useState('');
  const [submitting, setSubmitting] = useState<'approve' | 'reject' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showReject, setShowReject] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const extractedByKey = useMemo(() => {
    const map: Record<string, Extracao> = {};
    for (const extracao of detail.extracoes) {
      map[normalizeExtractionKey(extracao.campo)] = extracao;
    }
    return map;
  }, [detail.extracoes]);

  const issues = useMemo(() => buildIssues(doc, detail.extracoes, values), [doc, detail.extracoes, values]);
  const canReview = doc.status === 'aguardando_revisao' || doc.status === 'pendente';
  const currentStatus = statusMeta(doc.status);

  const handleChange = (key: string, value: string) => {
    setValues((current) => ({ ...current, [key]: value }));
    setEdited((current) => {
      const next = new Set(current);
      next.add(key);
      return next;
    });
  };

  const handleApprove = async () => {
    setActionError(null);
    if (!canReview) return;
    if (!reviewer.trim()) {
      setActionError('Informe o nome de quem está aprovando.');
      return;
    }
    const dados = buildDadosCorrigidos(doc, values);
    if (dados.valor_centavos === null || dados.valor_centavos <= 0) {
      setActionError('Informe um valor maior que zero. Exemplo: 1.234,56.');
      return;
    }
    if (issues.some((issue) => issue.tone === 'danger')) {
      setActionError('Corrija os campos destacados antes de aprovar.');
      return;
    }

    setSubmitting('approve');
    try {
      await aprovarDocumento(doc.id, {
        aprovado_por: reviewer.trim(),
        dados_corrigidos: dados,
        observacoes: observacoes.trim() || values.observacoes?.trim() || undefined,
      });
      window.localStorage.setItem('rpa.revisor', reviewer.trim());
      notify('Documento aprovado e registrado no histórico.', 'success');
      onReload();
    } catch (error) {
      const message = errorMessage(error);
      setActionError(message);
      notify(message, 'error');
    } finally {
      setSubmitting(null);
    }
  };

  const handleReject = async () => {
    setActionError(null);
    if (!canReview) return;
    if (!reviewer.trim()) {
      setActionError('Informe o nome de quem está rejeitando.');
      return;
    }
    if (!rejectReason.trim()) {
      setActionError('Descreva o motivo da rejeição.');
      return;
    }
    setSubmitting('reject');
    try {
      await rejeitarDocumento(doc.id, {
        rejeitado_por: reviewer.trim(),
        motivo: rejectReason.trim(),
      });
      window.localStorage.setItem('rpa.revisor', reviewer.trim());
      setShowReject(false);
      setRejectReason('');
      notify('Documento rejeitado e registrado no histórico.', 'success');
      onReload();
    } catch (error) {
      const message = errorMessage(error);
      setActionError(message);
      notify(message, 'error');
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <>
      <div className="review-back-row">
        <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={onBack}>
          Voltar à fila
        </Button>
      </div>

      <PageHeader
        title={doc.nome_arquivo}
        description={
          <span className="doc-subtitle">
            Recebido em {formatDateTime(doc.recebido_em)} · {ORIGIN_LABEL[doc.origem] ?? doc.origem} ·{' '}
            {TEXT_SOURCE_LABEL[doc.origem_texto] ?? doc.origem_texto}
          </span>
        }
        actions={
          <div className="badge-row">
            <StatusBadge status={doc.status} />
            <TipoBadge tipo={doc.tipo} />
            <ConfidenceBadge value={doc.confianca_geral} testId="document-confidence" />
          </div>
        }
      />

      <dl className="doc-meta-strip">
        <div>
          <dt>Cliente</dt>
          <dd>{doc.cliente_nome ?? '—'}</dd>
        </div>
        <div>
          <dt>Número / referência</dt>
          <dd>{values.numero_documento || values.numero_rps || '—'}</dd>
        </div>
        <div>
          <dt>Hash SHA-256</dt>
          <dd title={doc.hash}>{doc.hash ? `${doc.hash.slice(0, 12)}…` : '—'}</dd>
        </div>
        <div>
          <dt>Status atual</dt>
          <dd>
            <Badge tone={currentStatus.tone} dot>
              {currentStatus.label}
            </Badge>
          </dd>
        </div>
      </dl>

      <div className="review-grid">
        <DocumentViewer doc={doc} />

        <form
          className="review-pane review-form"
          onSubmit={(event) => event.preventDefault()}
          data-testid="review-form"
        >
          <header className="pane-head">
            <span className="pane-title">
              <FileSearch size={16} aria-hidden />
              Campos extraídos
            </span>
            <Badge tone="neutral">{fieldKeys.length} campos</Badge>
          </header>

          <div className="form-scroll">
            {doc.motivo_revisao ? (
              <details className="review-reason">
                <summary>Motivo da triagem</summary>
                <p>{doc.motivo_revisao}</p>
              </details>
            ) : null}
            <div className="issue-list">
              {issues.length > 0 ? (
                issues.map((issue, index) => (
                  <InlineNote key={`${issue.title}-${index}`} tone={issue.tone} title={issue.title}>
                    {issue.detail}
                  </InlineNote>
                ))
              ) : (
                <InlineNote tone="success" title="Sem inconsistências críticas detectadas">
                  Confira o documento original e aprove quando os campos estiverem corretos.
                </InlineNote>
              )}
            </div>

            <div className="field-grid">
              {fieldKeys.map((key) => {
                const meta = FIELD_META[key] ?? { label: fieldLabel(key), kind: 'text' as FieldKind };
                const extraction = extractedByKey[key];
                const isEdited = edited.has(key) || Boolean(extraction?.editado_manualmente);
                const full = meta.kind === 'textarea';
                const inputId = `field-${key}`;
                const commonProps = {
                  id: inputId,
                  className: 'input',
                  value: values[key] ?? '',
                  onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                    handleChange(key, event.target.value),
                  'data-testid': `field-${key}`,
                };

                return (
                  <div className={`field${full ? ' full' : ''}`} key={key}>
                    <label htmlFor={inputId}>
                      {meta.label}
                      {meta.required ? (
                        <span className="req" aria-label="campo obrigatório">
                          *
                        </span>
                      ) : null}
                    </label>

                    {meta.kind === 'textarea' ? (
                      <textarea {...commonProps} rows={3} className="input textarea" placeholder="Sem observações" />
                    ) : meta.kind === 'currency' ? (
                      <div className="input-affix">
                        <span className="input-prefix" aria-hidden>
                          R$
                        </span>
                        <input {...commonProps} type="text" inputMode="decimal" placeholder="0,00" />
                      </div>
                    ) : meta.kind === 'number' ? (
                      <input {...commonProps} type="text" inputMode="decimal" placeholder="0" />
                    ) : meta.kind === 'date' ? (
                      <input {...commonProps} type="text" placeholder="AAAA-MM-DD" />
                    ) : (
                      <input {...commonProps} type="text" placeholder="Não extraído" />
                    )}

                    {meta.helper ? <p className="field-helper">{meta.helper}</p> : null}

                    <div className="field-foot">
                      <span className="field-confidence">
                        {extraction ? (
                          <>
                            Confiança <ConfidenceBadge value={extraction.confianca} testId={`confidence-${key}`} />
                          </>
                        ) : (
                          <span className="field-missing">Não extraído</span>
                        )}
                      </span>
                      {isEdited ? <span className="edited-flag">Editado</span> : null}
                    </div>
                  </div>
                );
              })}
            </div>

            <section className="history-block">
              <div className="section-head">
                <h3>
                  <History size={15} aria-hidden />
                  Histórico de alterações
                </h3>
                <span className="section-count">{detail.historico.length}</span>
              </div>
              <HistoryList historico={detail.historico} />
            </section>
          </div>

          <div className="review-actions">
            {actionError ? (
              <InlineNote tone="danger" title="Ação não concluída">
                {actionError}
              </InlineNote>
            ) : null}

            {canReview ? (
              <>
                <div className="review-actions-fields">
                  <div className="field">
                    <label htmlFor="reviewer-name">Revisor</label>
                    <input
                      id="reviewer-name"
                      className="input"
                      value={reviewer}
                      onChange={(event) => setReviewer(event.target.value)}
                      data-testid="reviewer-name"
                      autoComplete="name"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="review-notes">Observações da aprovação (opcional)</label>
                    <input
                      id="review-notes"
                      className="input"
                      value={observacoes}
                      onChange={(event) => setObservacoes(event.target.value)}
                      placeholder="Ex.: valor conferido com o boleto original"
                    />
                  </div>
                </div>

                {showReject ? (
                  <div className="reject-panel" role="group" aria-label="Motivo da rejeição">
                    <InlineNote tone="danger" title="Rejeição definitiva">
                      O documento sai da fila de revisão e fica registrado no histórico com o motivo informado.
                    </InlineNote>
                    <label htmlFor="reject-reason">Motivo da rejeição</label>
                    <textarea
                      id="reject-reason"
                      className="input textarea"
                      rows={3}
                      value={rejectReason}
                      onChange={(event) => setRejectReason(event.target.value)}
                      placeholder="Ex.: documento duplicado de lançamento já aprovado"
                      data-testid="reject-reason"
                    />
                    <div className="reject-actions">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setShowReject(false);
                          setRejectReason('');
                        }}
                      >
                        Cancelar
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        icon={Ban}
                        loading={submitting === 'reject'}
                        onClick={() => void handleReject()}
                        data-testid="confirm-reject"
                      >
                        Confirmar rejeição
                      </Button>
                    </div>
                  </div>
                ) : null}

                <div className="review-actions-row">
                  <Button
                    variant="danger"
                    icon={Ban}
                    onClick={() => setShowReject((current) => !current)}
                    data-testid="reject-document"
                  >
                    Rejeitar
                  </Button>
                  <div className="action-spacer" />
                  <Button
                    variant="success"
                    icon={CheckCircle2}
                    loading={submitting === 'approve'}
                    onClick={() => void handleApprove()}
                    data-testid="approve-document"
                  >
                    Aprovar e lançar
                  </Button>
                </div>
              </>
            ) : (
              <div className="review-done">
                <InlineNote
                  tone={doc.status === 'rejeitado' || doc.status === 'erro' ? 'danger' : 'success'}
                  title={`Status: ${currentStatus.label}`}
                >
                  {doc.status === 'aprovado_auto' || doc.status === 'aprovado_humano'
                    ? 'Este documento já foi aprovado. O histórico abaixo mantém a trilha das alterações.'
                    : doc.status === 'rejeitado'
                      ? 'Este documento foi rejeitado e não pode ser lançado por esta tela.'
                      : 'Este documento não está na fila de revisão. Consulte o histórico para mais detalhes.'}
                </InlineNote>
                <Button variant="secondary" icon={ArrowLeft} onClick={onBack}>
                  Voltar à fila
                </Button>
              </div>
            )}
          </div>
        </form>
      </div>
    </>
  );
}

function ReviewQueue({
  clientId,
  refreshToken,
  navigate,
}: {
  clientId: string;
  refreshToken: number;
  navigate: (page: PageKey, id?: string) => void;
}) {
  const queue = useAsync(
    () => listDocumentos({ cliente_id: clientId || undefined, status: 'aguardando_revisao' }),
    [clientId, refreshToken],
  );
  const [search, setSearch] = useState('');

  const documents = queue.data ?? [];
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return documents;
    return documents.filter((doc) =>
      [doc.nome_arquivo, doc.cliente_nome ?? '', doc.tipo, doc.motivo_revisao ?? '']
        .join(' ')
        .toLowerCase()
        .includes(term),
    );
  }, [documents, search]);

  const averageConfidence =
    documents.length > 0
      ? documents.reduce((total, doc) => total + toPercent(doc.confianca_geral), 0) / documents.length
      : 0;
  const oldest = documents.reduce<string | null>((current, doc) => {
    if (!current) return doc.recebido_em;
    return doc.recebido_em < current ? doc.recebido_em : current;
  }, null);

  const header = (
    <PageHeader
      title="Fila de revisão"
      description="Documentos com confiança abaixo de 90%, OCR, Pix, tipo desconhecido ou campo crítico inválido."
      actions={
        <Button icon={RefreshCw} onClick={queue.reload} loading={queue.loading}>
          Atualizar fila
        </Button>
      }
    />
  );

  if (queue.loading && !queue.data) {
    return (
      <>
        {header}
        <Card>
          <TableSkeleton rows={5} columns={3} />
        </Card>
      </>
    );
  }

  if (queue.error && !queue.data) {
    return (
      <>
        {header}
        <ErrorState message={queue.error} onRetry={queue.reload} />
      </>
    );
  }

  return (
    <>
      {header}

      <div className="summary-strip" data-testid="review-summary">
        <div className="summary-item">
          <span>Na fila</span>
          <strong>{documents.length}</strong>
        </div>
        <div className="summary-item">
          <span>Confiança média</span>
          <strong>{averageConfidence.toFixed(0)}%</strong>
        </div>
        <div className="summary-item">
          <span>Mais antigo</span>
          <strong>{oldest ? ageLabel(oldest) : '—'}</strong>
        </div>
        <div className="summary-item summary-item-note">
          <AlertTriangle size={15} aria-hidden />
          <span>Aprovação automática só ocorre com confiança ≥ 90% e sem restrições.</span>
        </div>
      </div>

      <Card
        title="Pendentes"
        description={
          filtered.length === documents.length
            ? `${documents.length} documento${documents.length === 1 ? '' : 's'} aguardando conferência.`
            : `${filtered.length} de ${documents.length} documentos.`
        }
        action={
          <div className="search search-compact">
            <Search size={15} aria-hidden className="search-icon" />
            <input
              className="input"
              type="search"
              placeholder="Buscar arquivo, cliente ou motivo"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Buscar na fila de revisão"
              data-testid="review-search"
            />
          </div>
        }
        bodyClassName="flush"
        testId="review-queue"
      >
        {documents.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="Fila limpa"
            description="Nenhum documento aguarda revisão para este cliente. Novos itens entram aqui quando a confiança fica abaixo de 90% ou a regra de negócio exige conferência humana."
            action={
              <Button variant="secondary" onClick={() => navigate('documents')}>
                Ver todos os documentos
              </Button>
            }
            testId="review-empty"
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Search}
            title="Nenhum resultado para a busca"
            description="Tente outro nome de arquivo, cliente ou motivo de revisão."
            action={
              <Button variant="ghost" onClick={() => setSearch('')}>
                Limpar busca
              </Button>
            }
          />
        ) : (
          <div className="queue-list">
            {filtered.map((doc) => (
              <button
                type="button"
                className="queue-item"
                key={doc.id}
                onClick={() => navigate('review', doc.id)}
                data-testid={`review-item-${doc.id}`}
              >
                <span className="queue-file-icon">
                  <FileText size={18} aria-hidden />
                </span>
                <span className="queue-main">
                  <span className="queue-title">{doc.nome_arquivo}</span>
                  <span className="queue-meta">
                    <TipoBadge tipo={doc.tipo} />
                    <span>{doc.cliente_nome ?? 'Cliente não informado'}</span>
                    <span>Recebido em {formatDate(doc.recebido_em)}</span>
                  </span>
                  <span className="queue-reason">{truncate(doc.motivo_revisao ?? 'Revisão solicitada pelo pipeline.', 150)}</span>
                </span>
                <span className="queue-side">
                  <ConfidenceBadge value={doc.confianca_geral} />
                  <span className="queue-age">{ageLabel(doc.recebido_em)}</span>
                  <ChevronRight size={17} aria-hidden />
                </span>
              </button>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}

function DetailLoader({
  id,
  refreshToken,
  notify,
  navigate,
}: {
  id: string;
  refreshToken: number;
  notify: NotifyFn;
  navigate: (page: PageKey, id?: string) => void;
}) {
  const detail = useAsync(() => getDocumentoDetalhe(id), [id, refreshToken]);

  const back = () => navigate('review');

  if (detail.loading && !detail.data) {
    return (
      <>
        <div className="review-back-row">
          <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={back}>
            Voltar à fila
          </Button>
        </div>
        <PageHeader title="Carregando documento" description="Buscando extração, lançamento e histórico." />
        <div className="review-grid">
          <Card>
            <Skeleton height="520px" width="100%" />
          </Card>
          <Card>
            <Skeleton height="18px" width="42%" />
            <div style={{ height: 16 }} />
            <Skeleton height="38px" width="100%" />
            <div style={{ height: 12 }} />
            <Skeleton height="38px" width="100%" />
            <div style={{ height: 12 }} />
            <Skeleton height="38px" width="100%" />
            <div style={{ height: 12 }} />
            <Skeleton height="120px" width="100%" />
          </Card>
        </div>
      </>
    );
  }

  if (detail.error || !detail.data) {
    return (
      <>
        <div className="review-back-row">
          <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={back}>
            Voltar à fila
          </Button>
        </div>
        <ErrorState
          title="Documento não encontrado"
          message={detail.error ?? 'A API não retornou os dados deste documento.'}
          onRetry={detail.reload}
        />
      </>
    );
  }

  return (
    <ReviewDetail
      key={detail.data.documento.id}
      detail={detail.data}
      notify={notify}
      onReload={detail.reload}
      onBack={back}
    />
  );
}

export function ReviewPage({
  clientId,
  detailId,
  refreshToken,
  notify,
  navigate,
}: {
  clientId: string;
  detailId?: string;
  refreshToken: number;
  notify: NotifyFn;
  navigate: (page: PageKey, id?: string) => void;
}) {
  if (detailId) {
    return (
      <DetailLoader
        id={detailId}
        refreshToken={refreshToken}
        notify={notify}
        navigate={navigate}
      />
    );
  }
  return <ReviewQueue clientId={clientId} refreshToken={refreshToken} navigate={navigate} />;
}
