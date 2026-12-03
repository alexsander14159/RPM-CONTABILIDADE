import {
  CalendarClock,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  Mail,
  RefreshCw,
  Server,
  ShieldCheck,
} from 'lucide-react';
import type { Cliente } from '../../../types';
import type { HealthSnapshot, HealthState } from '../api';
import { Badge, Button, Card, InlineNote, PageHeader } from '../components/ui';
import { formatDateTime, type Tone } from '../lib/format';

const HEALTH_META: Record<HealthState, { label: string; tone: Tone }> = {
  ok: { label: 'Operacional', tone: 'success' },
  degraded: { label: 'Atenção', tone: 'warning' },
  offline: { label: 'Indisponível', tone: 'danger' },
  unknown: { label: 'Não informado', tone: 'neutral' },
};

const INTEGRATION_ICON = {
  imap: Mail,
  database: Database,
  scheduler: CalendarClock,
};

function formatUptime(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '—';
  const total = Math.max(0, Math.floor(seconds));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} min`;
  return `${minutes} min`;
}

export function SettingsPage({
  health,
  loading,
  onRefresh,
  clientId,
  clientes,
}: {
  health: HealthSnapshot | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  clientId: string;
  clientes: Cliente[];
}) {
  const selectedCliente = clientes.find((cliente) => cliente.id === clientId) ?? null;
  const overall = HEALTH_META[health?.state ?? 'unknown'];

  return (
    <>
      <PageHeader
        title="Configurações"
        description="Status das integrações locais, privacidade e informações do ambiente. Nenhum segredo é exibido nesta tela."
        actions={
          <Button icon={RefreshCw} onClick={() => void onRefresh()} loading={loading} data-testid="refresh-health">
            Atualizar status
          </Button>
        }
      />

      {health?.state === 'offline' ? (
        <InlineNote tone="danger" title="API local indisponível" testId="settings-offline">
          Não foi possível consultar o status das integrações. Inicie o servidor Express na porta 3001 e atualize.
        </InlineNote>
      ) : null}

      <div className="settings-grid">
        <Card
          title="Integrações"
          description="Somente o estado de saúde é retornado pela API. Credenciais permanecem no servidor."
          action={<Badge tone={overall.tone} dot>{overall.label}</Badge>}
          testId="settings-integrations"
        >
          <div className="integration-list">
            {(health?.integrations ?? []).map((integration) => {
              const meta = HEALTH_META[integration.state];
              const Icon = INTEGRATION_ICON[integration.key as keyof typeof INTEGRATION_ICON] ?? Server;
              return (
                <div className="integration-row" key={integration.key} data-testid={`integration-${integration.key}`}>
                  <span className={`integration-icon integration-${integration.state}`}>
                    <Icon size={18} aria-hidden />
                  </span>
                  <div className="integration-main">
                    <span className="integration-name">{integration.label}</span>
                    <span className="integration-detail">{integration.detail}</span>
                  </div>
                  <Badge tone={meta.tone} dot>
                    {meta.label}
                  </Badge>
                </div>
              );
            })}
          </div>
          <p className="settings-note">
            As conexões IMAP, banco PGlite/Supabase e agendador são configuradas no ambiente do servidor. O navegador
            recebe apenas o resultado sanitizado do endpoint <code>/api/health</code>.
          </p>
        </Card>

        <Card
          title="Privacidade e processamento local"
          description="Regras aplicadas ao fluxo de documentos deste escritório."
          testId="settings-privacy"
        >
          <ul className="security-list">
            <li>
              <ShieldCheck size={17} aria-hidden />
              <div>
                <strong>OCR e extração 100% locais</strong>
                <span>PDFs, XMLs e imagens não são enviados a APIs externas ou LLMs.</span>
              </div>
            </li>
            <li>
              <CheckCircle2 size={17} aria-hidden />
              <div>
                <strong>Sem credenciais no frontend</strong>
                <span>Chaves IMAP, banco e SMTP ficam somente no ambiente do servidor.</span>
              </div>
            </li>
            <li>
              <ShieldCheck size={17} aria-hidden />
              <div>
                <strong>Isolamento por cliente</strong>
                <span>Consultas e exportações usam o cliente ativo como filtro de tenant.</span>
              </div>
            </li>
            <li>
              <CheckCircle2 size={17} aria-hidden />
              <div>
                <strong>Logs sem dados sensíveis</strong>
                <span>CPF/CNPJ completos, valores pessoais e credenciais não devem ser registrados.</span>
              </div>
            </li>
          </ul>
        </Card>

        <Card title="Ambiente" description="Informações de execução do serviço local." testId="settings-environment">
          <dl className="kv-list">
            <div>
              <dt>API</dt>
              <dd>
                <code>Express · /api</code>
              </dd>
            </div>
            <div>
              <dt>Versão</dt>
              <dd>{health?.version ?? '—'}</dd>
            </div>
            <div>
              <dt>Uptime</dt>
              <dd>{formatUptime(health?.uptimeSeconds ?? null)}</dd>
            </div>
            <div>
              <dt>Última verificação</dt>
              <dd>{health ? formatDateTime(health.checkedAt) : '—'}</dd>
            </div>
            <div>
              <dt>Mensagem</dt>
              <dd>{health?.message ?? 'Aguardando primeira verificação.'}</dd>
            </div>
          </dl>
        </Card>

        <Card title="Exportação" description="Modelo aplicado ao cliente ativo." testId="settings-export">
          <dl className="kv-list">
            <div>
              <dt>Cliente ativo</dt>
              <dd>{selectedCliente?.nome ?? 'Todos os clientes'}</dd>
            </div>
            <div>
              <dt>Template Excel</dt>
              <dd>
                <code>{selectedCliente?.template_excel ?? 'padrao_cg_v1'}</code>
              </dd>
            </div>
            <div>
              <dt>Formato</dt>
              <dd>
                <span className="inline-icon">
                  <FileSpreadsheet size={14} aria-hidden />
                  .xlsx mensal
                </span>
              </dd>
            </div>
          </dl>
          <p className="settings-note">
            A exportação é gerada no servidor com valores em centavos convertidos para BRL. O arquivo inclui abas de
            lançamentos, resumo e pendências de revisão.
          </p>
        </Card>
      </div>

      <div className="settings-foot">
        <Server size={15} aria-hidden />
        <span>Triagem Contábil · MVP Fase 1 · Campina Grande/PB</span>
      </div>
    </>
  );
}
