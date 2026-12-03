import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, FileText, RefreshCw, Search } from 'lucide-react';
import type { DocumentStatus, DocumentType } from '../../../types';
import { listDocumentos } from '../api';
import {
  Button,
  Card,
  ConfidenceBadge,
  EmptyState,
  ErrorState,
  PageHeader,
  StatusBadge,
  TableSkeleton,
  TipoBadge,
} from '../components/ui';
import {
  formatDate,
  ORIGIN_LABEL,
  STATUS_META,
  TIPO_META,
  toPercent,
  truncate,
} from '../lib/format';
import { useAsync } from '../lib/hooks';
import type { PageKey } from '../routes';

const PAGE_SIZE = 20;

export function DocumentsPage({
  clientId,
  refreshToken,
  navigate,
}: {
  clientId: string;
  refreshToken: number;
  navigate: (page: PageKey, id?: string) => void;
}) {
  const [status, setStatus] = useState<DocumentStatus | ''>('');
  const [tipo, setTipo] = useState<DocumentType | ''>('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const documents = useAsync(
    () =>
      listDocumentos({
        cliente_id: clientId || undefined,
        status: status || undefined,
        tipo: tipo || undefined,
      }),
    [clientId, status, tipo, refreshToken],
  );

  useEffect(() => {
    setPage(1);
  }, [clientId, status, tipo, search]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const source = documents.data ?? [];
    if (!term) return source;
    return source.filter((doc) =>
      [doc.nome_arquivo, doc.cliente_nome ?? '', doc.tipo, doc.status]
        .join(' ')
        .toLowerCase()
        .includes(term),
    );
  }, [documents.data, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const filtersActive = Boolean(status || tipo || search.trim());

  const clearFilters = () => {
    setStatus('');
    setTipo('');
    setSearch('');
  };

  const header = (
    <PageHeader
      title="Documentos e histórico"
      description={
        clientId
          ? 'Arquivos do cliente selecionado, com status, tipo e confiança da extração.'
          : 'Todos os documentos processados, consolidados entre os clientes.'
      }
      actions={
        <Button icon={RefreshCw} onClick={documents.reload} loading={documents.loading}>
          Atualizar
        </Button>
      }
    />
  );

  if (documents.loading && !documents.data) {
    return (
      <>
        {header}
        <Card>
          <TableSkeleton rows={7} columns={6} />
        </Card>
      </>
    );
  }

  if (documents.error && !documents.data) {
    return (
      <>
        {header}
        <ErrorState message={documents.error} onRetry={documents.reload} />
      </>
    );
  }

  return (
    <>
      {header}

      <Card bodyClassName="flush" testId="documents-card">
        <div className="toolbar">
          <div className="search">
            <Search size={16} aria-hidden className="search-icon" />
            <input
              className="input"
              type="search"
              placeholder="Buscar por arquivo, cliente ou tipo"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Buscar documentos"
              data-testid="documents-search"
            />
          </div>

          <label className="sr-only" htmlFor="filter-status">
            Filtrar por status
          </label>
          <select
            id="filter-status"
            className="select select-inline"
            value={status}
            onChange={(event) => setStatus(event.target.value as DocumentStatus | '')}
            data-testid="filter-status"
          >
            <option value="">Todos os status</option>
            {Object.entries(STATUS_META).map(([value, meta]) => (
              <option key={value} value={value}>
                {meta.label}
              </option>
            ))}
          </select>

          <label className="sr-only" htmlFor="filter-tipo">
            Filtrar por tipo de documento
          </label>
          <select
            id="filter-tipo"
            className="select select-inline"
            value={tipo}
            onChange={(event) => setTipo(event.target.value as DocumentType | '')}
            data-testid="filter-type"
          >
            <option value="">Todos os tipos</option>
            {Object.entries(TIPO_META).map(([value, meta]) => (
              <option key={value} value={value}>
                {meta.label}
              </option>
            ))}
          </select>

          <span className="toolbar-meta">
            {filtered.length} documento{filtered.length === 1 ? '' : 's'}
            {filtersActive ? ' no filtro' : ''}
          </span>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={FileText}
            title={filtersActive ? 'Nenhum documento com esses filtros' : 'Nenhum documento processado'}
            description={
              filtersActive
                ? 'Ajuste o status, o tipo ou a busca para encontrar o arquivo desejado.'
                : 'Envie um documento pelo painel ou execute a triagem da caixa de e-mail. Os arquivos aparecem aqui após a classificação.'
            }
            action={
              filtersActive ? (
                <Button variant="secondary" onClick={clearFilters}>
                  Limpar filtros
                </Button>
              ) : (
                <Button variant="secondary" onClick={() => navigate('dashboard')}>
                  Ir para o painel
                </Button>
              )
            }
            testId="documents-empty"
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="table" data-testid="documents-table">
                <thead>
                  <tr>
                    <th scope="col">Documento</th>
                    <th scope="col">Cliente</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Recebido</th>
                    <th scope="col">Status</th>
                    <th scope="col">Confiança</th>
                    <th scope="col" className="th-actions">
                      Ação
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((doc) => {
                    const confidence = toPercent(doc.confianca_geral);
                    return (
                      <tr key={doc.id} data-testid={`document-row-${doc.id}`}>
                        <td>
                          <div className="cell-with-icon">
                            <span className="cell-icon">
                              <FileText size={15} aria-hidden />
                            </span>
                            <span className="cell-stack">
                              <span className="cell-title" title={doc.nome_arquivo}>
                                {truncate(doc.nome_arquivo, 48)}
                              </span>
                              <span className="cell-sub">{ORIGIN_LABEL[doc.origem] ?? doc.origem}</span>
                            </span>
                          </div>
                        </td>
                        <td>
                          <span className="cell-title">{doc.cliente_nome ?? '—'}</span>
                        </td>
                        <td>
                          <TipoBadge tipo={doc.tipo} />
                        </td>
                        <td>
                          <span className="cell-date">{formatDate(doc.recebido_em)}</span>
                        </td>
                        <td>
                          <StatusBadge status={doc.status} />
                        </td>
                        <td>
                          <div className="confidence-cell">
                            <ConfidenceBadge value={doc.confianca_geral} />
                            <span className="confidence-bar" aria-hidden>
                              <span style={{ width: `${confidence}%` }} />
                            </span>
                          </div>
                        </td>
                        <td className="td-actions">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => navigate('review', doc.id)}
                            data-testid={`open-document-${doc.id}`}
                          >
                            {doc.status === 'aguardando_revisao' ? 'Revisar' : 'Detalhes'}
                            <ArrowRight size={14} aria-hidden />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {filtered.length > PAGE_SIZE ? (
              <div className="pagination">
                <span>
                  Página {safePage} de {totalPages} · {filtered.length} registros
                </span>
                <div className="pagination-actions">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={ChevronLeft}
                    disabled={safePage <= 1}
                    onClick={() => setPage(Math.max(1, safePage - 1))}
                    aria-label="Página anterior"
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={ChevronRight}
                    disabled={safePage >= totalPages}
                    onClick={() => setPage(Math.min(totalPages, safePage + 1))}
                    aria-label="Próxima página"
                  />
                </div>
              </div>
            ) : null}
          </>
        )}
      </Card>
    </>
  );
}
