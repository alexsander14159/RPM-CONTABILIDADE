export type DocumentType =
  | 'nfse_cg'
  | 'energisa'
  | 'cagepa'
  | 'boleto'
  | 'nfe_xml'
  | 'pix_despesa'
  | 'desconhecido';

export type DocumentOrigin = 'email' | 'upload' | 'local_folder';

export type DocumentStatus =
  | 'pendente'
  | 'aprovado_auto'
  | 'aguardando_revisao'
  | 'aprovado_humano'
  | 'rejeitado'
  | 'erro';

export type TextSource = 'pdf_text' | 'ocr' | 'xml' | 'none';

export type JobStatus = 'running' | 'completed' | 'failed';

export type JobType = 'daily_ingest' | 'manual_run' | 'proof_of_concept' | 'heartbeat';

export interface Cliente {
  id: string;
  nome: string;
  cnpj_cpf: string | null;
  email_padrao: string;
  template_excel: string;
  ativo: boolean;
  criado_em: string;
}

export interface CreateClienteInput {
  nome: string;
  cnpj_cpf?: string | null;
  email_padrao: string;
  template_excel?: string;
}

export interface Documento {
  id: string;
  cliente_id: string;
  cliente_nome?: string;
  tipo: DocumentType;
  origem: DocumentOrigin;
  origem_texto: TextSource;
  nome_arquivo: string;
  arquivo_path: string;
  hash: string;
  recebido_em: string;
  status: DocumentStatus;
  confianca_geral: number; // 0 to 1 (e.g. 0.95 = 95%)
  motivo_revisao: string | null;
  erro_mensagem: string | null;
}

export interface Extracao {
  id: string;
  documento_id: string;
  campo: string;
  valor: string | null;
  confianca: number; // 0 to 1
  editado_manualmente: boolean;
}

export interface LancamentoDados {
  tipo: DocumentType;
  valor_centavos: number | null;
  data_vencimento: string | null;
  competencia: string | null;
  emitente_nome: string | null;
  emitente_documento: string | null;
  tomador_nome?: string | null;
  tomador_documento?: string | null;
  numero_documento?: string | null;
  numero_rps?: string | null;
  iss_centavos?: number | null;
  matricula?: string | null;
  consumo_kwh?: number | null;
  consumo_m3?: number | null;
  linha_digitavel?: string | null;
  chave_nfe?: string | null;
  observacoes?: string | null;
}

export interface Lancamento {
  id: string;
  documento_id: string;
  cliente_id: string;
  dados: LancamentoDados;
  aprovado_por: string | null;
  aprovado_em: string | null;
}

export interface JobRun {
  id: string;
  tipo: JobType;
  iniciado_em: string;
  finalizado_em: string | null;
  status: JobStatus;
  qtd_ok: number;
  qtd_revisao: number;
  qtd_erro: number;
  detalhes: string | null;
}

export interface AuditLog {
  id: string;
  cliente_id: string | null;
  documento_id: string | null;
  acao: string;
  ator: string;
  detalhes: Record<string, unknown>;
  criado_em: string;
}

export interface DocumentoDetalhe {
  documento: Documento;
  extracoes: Extracao[];
  lancamento: Lancamento | null;
  historico: AuditLog[];
}

export interface ValidationIssue {
  campo: string;
  codigo: string;
  mensagem: string;
  critico: boolean;
}

export interface ValidationResult {
  valido: boolean;
  confianca_final: number;
  exige_revisao: boolean;
  motivos: string[];
  issues: ValidationIssue[];
}

export interface DashboardMetrics {
  total_processados: number; // real (medido no banco)
  aprovados_auto: number; // real
  aprovados_humano: number; // real
  aguardando_revisao: number; // real
  rejeitados: number; // real
  com_erro: number; // real
  taxa_automacao_pct: number; // real: (aprovados_auto / total_validos) * 100
  horas_economizadas_estimadas: number; // estimado (ex: 4 min/doc aprovado - claramente rotulado)
  minutos_por_doc_estimado: number;
  por_tipo: Array<{
    tipo: DocumentType;
    total: number;
    aprovados_auto: number;
    aguardando_revisao: number;
    erro: number;
    confianca_media_pct: number;
  }>;
  historico_diario: Array<{
    data: string;
    aprovados: number;
    revisao: number;
    erro: number;
  }>;
}

export interface ReviewApprovePayload {
  aprovado_por: string;
  dados_corrigidos: LancamentoDados;
  observacoes?: string;
}

export interface ReviewRejectPayload {
  rejeitado_por: string;
  motivo: string;
}
