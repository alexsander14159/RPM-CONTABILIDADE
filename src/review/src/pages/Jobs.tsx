import { useMemo, useState } from 'react';
import { Activity, Clock3, Play, RefreshCw } from 'lucide-react';
import { errorMessage, executarJob, listJobs, listLogs } from '../api';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  JobStatusBadge,
  PageHeader,
  TableSkeleton,
  type NotifyFn,
} from '../components/ui';
import {
  ageLabel,
  formatDateTime,
  formatDuration,
  formatNumber,
  humanizeAction,
  JOB_TYPE_LABEL,
  summarizeDetails,
  truncate,
} from '../lib/format';
import { useAsync } from '../lib/hooks';

export function JobsPage({
  clientId,
  refreshToken,
  notify,
}: {
  clientId: string;
  refreshToken: number;
  notify: NotifyFn;
}) {
  const [limit, setLimit] = useState(100);
  const [running, setRunning] = useState(false);

  const jobs = useAsync(() => listJobs(), [refreshToken]);
  const logs = useAsync(() => listLogs(clientId || undefined, limit), [clientId, limit, refreshToken]);

  const orderedJobs = useMemo(
    () => [...(jobs.data ?? [])].sort((a, b) => b.iniciado_em.localeCompare(a.iniciado_em)),
    [jobs.data],
  );
  const heartbeat = orderedJobs.find((job) => job.tipo === 'heartbeat') ?? null;
  const runningJobs = orderedJobs.filter((job) => job.status === 'running').length;

  const refreshAll = () => {
    jobs.reload();
    logs.reload();
  };

  const handleRun = async () => {
    setRunning(true);
    try {
      await executarJob(clientId || undefined);
      notify('Execução manual iniciada. Acompanhe o status na tabela de jobs.', 'info');
      refreshAll();
    } catch (error) {
      notify(errorMessage(error), 'error');
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Logs e jobs"
        description="Execuções do robô, heartbeat do agendador e trilha de auditoria das ações humanas."
        actions={
          <>
            <Button icon={RefreshCw} onClick={refreshAll}>
              Atualizar
            </Button>
            <Button variant="primary" icon={Play} loading={running} onClick={() => void handleRun()} data-testid="run-job">
              Executar triagem
            </Button>
          </>
        }
      />

      <div className="summary-strip" data-testid="jobs-summary">
        <div className="summary-item">
          <span>Heartbeat</span>
          <strong>{heartbeat ? <JobStatusBadge status={heartbeat.status} /> : 'Sem registro'}</strong>
        </div>
        <div className="summary-item">
          <span>Último heartbeat</span>
          <strong className="summary-value">{heartbeat ? formatDateTime(heartbeat.iniciado_em) : '—'}</strong>
        </div>
        <div className="summary-item">
          <span>Em execução agora</span>
          <strong>{runningJobs}</strong>
        </div>
        <div className="summary-item summary-item-note">
          <Activity size={15} aria-hidden />
          <span>
            O agendamento roda no servidor local. O navegador exibe apenas o status, sem credenciais.
          </span>
        </div>
      </div>

      <Card
        title="Execuções do robô"
        description={
          heartbeat
            ? `Último heartbeat ${ageLabel(heartbeat.iniciado_em)}. ${formatNumber(orderedJobs.length)} execuções no histórico recente.`
            : 'Nenhum heartbeat registrado ainda. Execute a triagem para iniciar o histórico.'
        }
        action={<Button size="sm" variant="ghost" icon={RefreshCw} onClick={jobs.reload} aria-label="Atualizar jobs" />}
        bodyClassName="flush"
        testId="jobs-card"
      >
        {jobs.loading && !jobs.data ? (
          <div className="card-pad">
            <TableSkeleton rows={5} columns={7} />
          </div>
        ) : jobs.error && !jobs.data ? (
          <div className="card-pad">
            <ErrorState message={jobs.error} onRetry={jobs.reload} />
          </div>
        ) : orderedJobs.length === 0 ? (
          <EmptyState
            icon={Clock3}
            title="Nenhuma execução registrada"
            description="Os jobs de ingestão diária, execução manual e heartbeat aparecem aqui com contadores de sucesso, revisão e erro."
            action={
              <Button variant="primary" icon={Play} loading={running} onClick={() => void handleRun()}>
                Executar triagem
              </Button>
            }
            testId="jobs-empty"
          />
        ) : (
          <div className="table-wrap">
            <table className="table" data-testid="jobs-table">
              <thead>
                <tr>
                  <th scope="col">Tipo</th>
                  <th scope="col">Início</th>
                  <th scope="col">Duração</th>
                  <th scope="col">Status</th>
                  <th scope="col">OK</th>
                  <th scope="col">Revisão</th>
                  <th scope="col">Erros</th>
                  <th scope="col">Detalhes</th>
                </tr>
              </thead>
              <tbody>
                {orderedJobs.map((job) => (
                  <tr key={job.id} data-testid={`job-row-${job.id}`}>
                    <td>
                      <span className="cell-title">{JOB_TYPE_LABEL[job.tipo] ?? job.tipo}</span>
                    </td>
                    <td>
                      <span className="cell-date">{formatDateTime(job.iniciado_em)}</span>
                    </td>
                    <td>
                      <span className="cell-date">{formatDuration(job.iniciado_em, job.finalizado_em)}</span>
                    </td>
                    <td>
                      <JobStatusBadge status={job.status} />
                    </td>
                    <td className="num-cell">{formatNumber(job.qtd_ok)}</td>
                    <td className="num-cell">{formatNumber(job.qtd_revisao)}</td>
                    <td className="num-cell">{formatNumber(job.qtd_erro)}</td>
                    <td>
                      <span className="cell-sub" title={job.detalhes ?? undefined}>
                        {job.detalhes ? truncate(job.detalhes, 64) : '—'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title="Auditoria"
        description="Ações humanas e eventos do pipeline. Dados sensíveis não devem ser registrados nos logs."
        action={
          <label className="inline-field" htmlFor="logs-limit">
            <span>Limite</span>
            <select
              id="logs-limit"
              className="select select-inline"
              value={limit}
              onChange={(event) => setLimit(Number(event.target.value))}
              data-testid="logs-limit"
            >
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={200}>200</option>
            </select>
          </label>
        }
        bodyClassName="flush"
        testId="logs-card"
      >
        {logs.loading && !logs.data ? (
          <div className="card-pad">
            <TableSkeleton rows={6} columns={5} />
          </div>
        ) : logs.error && !logs.data ? (
          <div className="card-pad">
            <ErrorState message={logs.error} onRetry={logs.reload} />
          </div>
        ) : (logs.data ?? []).length === 0 ? (
          <EmptyState
            icon={Activity}
            title="Nenhum evento de auditoria"
            description="Aprovações, rejeições, uploads e execuções de job geram registros nesta trilha."
            testId="logs-empty"
          />
        ) : (
          <div className="table-wrap">
            <table className="table" data-testid="logs-table">
              <thead>
                <tr>
                  <th scope="col">Quando</th>
                  <th scope="col">Ator</th>
                  <th scope="col">Ação</th>
                  <th scope="col">Documento</th>
                  <th scope="col">Detalhes</th>
                </tr>
              </thead>
              <tbody>
                {(logs.data ?? []).map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      <span className="cell-date">{formatDateTime(entry.criado_em)}</span>
                    </td>
                    <td>
                      <span className="cell-title">{entry.ator}</span>
                    </td>
                    <td>
                      <span className="cell-title">{humanizeAction(entry.acao)}</span>
                    </td>
                    <td>
                      <code className="code-chip">{entry.documento_id ? `${entry.documento_id.slice(0, 8)}…` : '—'}</code>
                    </td>
                    <td>
                      <span className="cell-sub">{summarizeDetails(entry.detalhes) ?? '—'}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
