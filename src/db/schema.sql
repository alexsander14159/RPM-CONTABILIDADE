-- Schema PostgreSQL / Supabase — RPA Triagem Contábil
-- Compatível com @electric-sql/pglite (local) e Supabase PostgreSQL

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS clientes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL,
  cnpj_cpf TEXT,
  email_padrao TEXT NOT NULL,
  template_excel TEXT NOT NULL DEFAULT 'padrao_cg_v1',
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_clientes_email ON clientes (LOWER(email_padrao));

CREATE TABLE IF NOT EXISTS documentos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('nfse_cg', 'energisa', 'cagepa', 'boleto', 'nfe_xml', 'pix_despesa', 'desconhecido')),
  origem TEXT NOT NULL CHECK (origem IN ('email', 'upload', 'local_folder')),
  origem_texto TEXT NOT NULL DEFAULT 'none' CHECK (origem_texto IN ('pdf_text', 'ocr', 'xml', 'none')),
  nome_arquivo TEXT NOT NULL,
  arquivo_path TEXT NOT NULL,
  hash TEXT NOT NULL,
  recebido_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL CHECK (status IN ('pendente', 'aprovado_auto', 'aguardando_revisao', 'aprovado_humano', 'rejeitado', 'erro')),
  confianca_geral NUMERIC(5, 4) NOT NULL DEFAULT 0,
  motivo_revisao TEXT,
  erro_mensagem TEXT,
  CONSTRAINT uq_documentos_cliente_hash UNIQUE (cliente_id, hash)
);

CREATE INDEX IF NOT EXISTS idx_documentos_cliente_status ON documentos (cliente_id, status);
CREATE INDEX IF NOT EXISTS idx_documentos_recebido_em ON documentos (recebido_em DESC);

CREATE TABLE IF NOT EXISTS extracoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  documento_id UUID NOT NULL REFERENCES documentos(id) ON DELETE CASCADE,
  campo TEXT NOT NULL,
  valor TEXT,
  confianca NUMERIC(5, 4) NOT NULL DEFAULT 0,
  editado_manualmente BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT uq_extracoes_doc_campo UNIQUE (documento_id, campo)
);

CREATE INDEX IF NOT EXISTS idx_extracoes_doc ON extracoes (documento_id);

CREATE TABLE IF NOT EXISTS lancamentos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  documento_id UUID NOT NULL UNIQUE REFERENCES documentos(id) ON DELETE CASCADE,
  cliente_id UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  dados JSONB NOT NULL,
  aprovado_por TEXT,
  aprovado_em TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_lancamentos_cliente ON lancamentos (cliente_id, aprovado_em DESC);

CREATE TABLE IF NOT EXISTS jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo TEXT NOT NULL CHECK (tipo IN ('daily_ingest', 'manual_run', 'proof_of_concept', 'heartbeat')),
  iniciado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finalizado_em TIMESTAMPTZ,
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
  qtd_ok INTEGER NOT NULL DEFAULT 0,
  qtd_revisao INTEGER NOT NULL DEFAULT 0,
  qtd_erro INTEGER NOT NULL DEFAULT 0,
  detalhes TEXT
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id UUID REFERENCES clientes(id) ON DELETE SET NULL,
  documento_id UUID REFERENCES documentos(id) ON DELETE SET NULL,
  acao TEXT NOT NULL,
  ator TEXT NOT NULL,
  detalhes JSONB NOT NULL DEFAULT '{}'::jsonb,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_doc ON audit_logs (documento_id, criado_em DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_cliente ON audit_logs (cliente_id, criado_em DESC);
