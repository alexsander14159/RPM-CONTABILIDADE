import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Building2,
  Mail,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import type { Cliente } from '../../../types';
import { createCliente, errorMessage, updateCliente } from '../api';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  InlineNote,
  PageHeader,
  TableSkeleton,
  type NotifyFn,
} from '../components/ui';
import { formatDate, initials } from '../lib/format';
import type { PageKey } from '../routes';

interface ClientesPageProps {
  clientes: Cliente[];
  loading: boolean;
  error: string | null;
  onReload: () => Promise<void>;
  notify: NotifyFn;
  onSelectClient: (id: string) => void;
  navigate: (page: PageKey, id?: string) => void;
}

interface ClientForm {
  nome: string;
  cnpj_cpf: string;
  email_padrao: string;
  template_excel: string;
}

const EMPTY_FORM: ClientForm = {
  nome: '',
  cnpj_cpf: '',
  email_padrao: '',
  template_excel: 'padrao_cg_v1',
};

export function ClientesPage({
  clientes,
  loading,
  error,
  onReload,
  notify,
  onSelectClient,
  navigate,
}: ClientesPageProps) {
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<ClientForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const activeCount = clientes.filter((cliente) => cliente.ativo).length;

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return clientes;
    return clientes.filter((cliente) =>
      [cliente.nome, cliente.cnpj_cpf ?? '', cliente.email_padrao, cliente.template_excel]
        .join(' ')
        .toLowerCase()
        .includes(term),
    );
  }, [clientes, search]);

  const updateField = (field: keyof ClientForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    if (!form.nome.trim()) {
      setFormError('Informe o nome do cliente.');
      return;
    }
    if (!form.email_padrao.trim() || !form.email_padrao.includes('@')) {
      setFormError('Informe um e-mail padrão válido para o cliente.');
      return;
    }

    setSaving(true);
    try {
      const created = await createCliente({
        nome: form.nome.trim(),
        cnpj_cpf: form.cnpj_cpf.trim() || null,
        email_padrao: form.email_padrao.trim(),
        template_excel: form.template_excel.trim() || 'padrao_cg_v1',
      });
      notify(`Cliente "${form.nome.trim()}" cadastrado.`, 'success');
      setForm(EMPTY_FORM);
      setShowForm(false);
      await onReload();
      if (created && typeof created.id === 'string' && created.id) {
        onSelectClient(created.id);
      }
    } catch (submitError) {
      const message = errorMessage(submitError);
      setFormError(message);
      notify(message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (cliente: Cliente) => {
    setBusyId(cliente.id);
    try {
      await updateCliente(cliente.id, { ativo: !cliente.ativo });
      notify(
        `Cliente "${cliente.nome}" ${cliente.ativo ? 'desativado' : 'reativado'}.`,
        'success',
      );
      await onReload();
    } catch (toggleError) {
      notify(errorMessage(toggleError), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openClient = (cliente: Cliente) => {
    onSelectClient(cliente.id);
    navigate('dashboard');
  };

  const header = (
    <PageHeader
      title="Clientes"
      description={`${clientes.length} cadastrado${clientes.length === 1 ? '' : 's'} · ${activeCount} ativo${
        activeCount === 1 ? '' : 's'
      }. O cliente ativo na barra lateral filtra documentos, métricas e revisão.`}
      actions={
        <>
          <Button icon={RefreshCw} onClick={() => void onReload()} loading={loading}>
            Atualizar
          </Button>
          <Button
            variant="primary"
            icon={Plus}
            onClick={() => {
              setShowForm((current) => !current);
              setFormError(null);
            }}
            data-testid="new-client"
          >
            Novo cliente
          </Button>
        </>
      }
    />
  );

  if (loading && clientes.length === 0 && !error) {
    return (
      <>
        {header}
        <Card>
          <TableSkeleton rows={5} columns={5} />
        </Card>
      </>
    );
  }

  if (error && clientes.length === 0) {
    return (
      <>
        {header}
        <ErrorState message={error} onRetry={() => void onReload()} />
      </>
    );
  }

  return (
    <>
      {header}

      <InlineNote tone="info" title="Isolamento por cliente" testId="clients-isolation-note">
        Documentos, lançamentos, logs e exportações usam o <strong>cliente ativo</strong> como filtro. Desativar um
        cliente não apaga o histórico; apenas o remove das seleções padrão.
      </InlineNote>

      {showForm ? (
        <Card
          title="Cadastrar cliente"
          description="O e-mail padrão identifica os remetentes deste escritório na ingestão IMAP."
          className="form-card"
          testId="client-form"
        >
          <form onSubmit={(event) => void handleSubmit(event)}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="client-name">
                  Nome do cliente <span className="req">*</span>
                </label>
                <input
                  id="client-name"
                  className="input"
                  value={form.nome}
                  onChange={(event) => updateField('nome', event.target.value)}
                  placeholder="Ex.: Escritório Contábil Silva"
                  data-testid="client-name"
                  autoFocus
                />
              </div>
              <div className="field">
                <label htmlFor="client-doc">CNPJ ou CPF</label>
                <input
                  id="client-doc"
                  className="input"
                  value={form.cnpj_cpf}
                  onChange={(event) => updateField('cnpj_cpf', event.target.value)}
                  placeholder="Somente números ou formatado"
                  data-testid="client-doc"
                />
              </div>
              <div className="field">
                <label htmlFor="client-email">
                  E-mail padrão <span className="req">*</span>
                </label>
                <input
                  id="client-email"
                  className="input"
                  type="email"
                  value={form.email_padrao}
                  onChange={(event) => updateField('email_padrao', event.target.value)}
                  placeholder="contabilidade@exemplo.com.br"
                  data-testid="client-email"
                />
              </div>
              <div className="field">
                <label htmlFor="client-template">Template Excel</label>
                <input
                  id="client-template"
                  className="input"
                  value={form.template_excel}
                  onChange={(event) => updateField('template_excel', event.target.value)}
                  placeholder="padrao_cg_v1"
                  data-testid="client-template"
                />
              </div>

              {formError ? (
                <div className="form-grid-full">
                  <InlineNote tone="danger" title="Cadastro não concluído">
                    {formError}
                  </InlineNote>
                </div>
              ) : null}

              <div className="form-actions form-grid-full">
                <Button
                  variant="ghost"
                  onClick={() => {
                    setShowForm(false);
                    setForm(EMPTY_FORM);
                    setFormError(null);
                  }}
                >
                  Cancelar
                </Button>
                <Button type="submit" variant="primary" icon={UserPlus} loading={saving} data-testid="submit-client">
                  Cadastrar cliente
                </Button>
              </div>
            </div>
          </form>
        </Card>
      ) : null}

      {clientes.length === 0 ? (
        <Card>
          <EmptyState
            icon={Building2}
            title="Cadastre o primeiro cliente"
            description="Cada cliente tem e-mail padrão, CNPJ/CPF e template Excel próprios. Todos os documentos e lançamentos ficam isolados por cliente."
            action={
              <Button variant="primary" icon={Plus} onClick={() => setShowForm(true)}>
                Cadastrar cliente
              </Button>
            }
            testId="clients-empty"
          />
        </Card>
      ) : (
        <Card bodyClassName="flush" testId="clients-card">
          <div className="toolbar">
            <div className="search">
              <Search size={16} aria-hidden className="search-icon" />
              <input
                className="input"
                type="search"
                placeholder="Buscar por nome, documento ou e-mail"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Buscar clientes"
                data-testid="clients-search"
              />
            </div>
            <span className="toolbar-meta">
              {filtered.length} de {clientes.length} clientes
            </span>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={Search}
              title="Nenhum cliente encontrado"
              description="Tente outro nome, documento ou e-mail."
              action={
                <Button variant="ghost" onClick={() => setSearch('')}>
                  Limpar busca
                </Button>
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="table" data-testid="clients-table">
                <thead>
                  <tr>
                    <th scope="col">Cliente</th>
                    <th scope="col">Contato</th>
                    <th scope="col">Template Excel</th>
                    <th scope="col">Status</th>
                    <th scope="col">Criado em</th>
                    <th scope="col" className="th-actions">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((cliente) => (
                    <tr key={cliente.id} data-testid={`client-row-${cliente.id}`}>
                      <td>
                        <div className="cell-with-icon">
                          <span className="avatar">{initials(cliente.nome)}</span>
                          <span className="cell-stack">
                            <span className="cell-title">{cliente.nome}</span>
                            <span className="cell-sub">
                              {cliente.cnpj_cpf ? cliente.cnpj_cpf : 'Documento não informado'}
                            </span>
                          </span>
                        </div>
                      </td>
                      <td>
                        <span className="cell-with-icon cell-with-icon-compact">
                          <Mail size={14} aria-hidden />
                          <span className="cell-sub">{cliente.email_padrao}</span>
                        </span>
                      </td>
                      <td>
                        <code className="code-chip">{cliente.template_excel}</code>
                      </td>
                      <td>
                        <Badge tone={cliente.ativo ? 'success' : 'neutral'} dot>
                          {cliente.ativo ? 'Ativo' : 'Inativo'}
                        </Badge>
                      </td>
                      <td>
                        <span className="cell-date">{formatDate(cliente.criado_em)}</span>
                      </td>
                      <td className="td-actions">
                        <div className="row-actions">
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={cliente.ativo ? PowerOff : Power}
                            loading={busyId === cliente.id}
                            onClick={() => void handleToggle(cliente)}
                            data-testid={`toggle-client-${cliente.id}`}
                          >
                            {cliente.ativo ? 'Desativar' : 'Ativar'}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => openClient(cliente)}
                            data-testid={`open-client-${cliente.id}`}
                          >
                            Abrir painel
                            <ArrowRight size={14} aria-hidden />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="card-footnote">
            <ShieldCheck size={14} aria-hidden />
            Credenciais de banco e IMAP nunca são enviadas ao navegador.
          </div>
        </Card>
      )}
    </>
  );
}
