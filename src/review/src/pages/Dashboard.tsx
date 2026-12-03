import { useRef, useState, type ChangeEvent } from 'react';
import { ArrowRight, CheckCircle2, Download, FileText, Inbox, Play, Upload } from 'lucide-react';
import type { Cliente } from '../../../types';
import { errorMessage, executarJob, exportExcel, getMetrics, listDocumentos, uploadDocumento } from '../api';
import { Badge, Button, ErrorState, PageHeader, Skeleton, type NotifyFn } from '../components/ui';
import { formatNumber, formatShortDay, statusMeta, tipoShort } from '../lib/format';
import { useAsync } from '../lib/hooks';
import type { PageKey } from '../routes';

interface DashboardPageProps {
  clientId: string;
  clientes: Cliente[];
  refreshToken: number;
  notify: NotifyFn;
  navigate: (page: PageKey, id?: string) => void;
}

export function DashboardPage({ clientId, clientes, refreshToken, notify, navigate }: DashboardPageProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [month, setMonth] = useState('');
  const [uploading, setUploading] = useState(false);
  const [running, setRunning] = useState(false);
  const [exporting, setExporting] = useState(false);
  const snapshot = useAsync(async () => {
    const [metricas, documentos] = await Promise.all([
      getMetrics(clientId || undefined), listDocumentos(clientId ? { cliente_id: clientId } : undefined),
    ]);
    return { metricas, recentes: documentos.slice(0, 6) };
  }, [clientId, refreshToken]);
  const selected = clientes.find((cliente) => cliente.id === clientId);

  async function handleUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !clientId) return;
    setUploading(true);
    try {
      const { documento } = await uploadDocumento(file, clientId);
      notify(`${file.name} · ${statusMeta(documento.status).label}`, 'success');
      snapshot.reload();
    } catch (error) {
      notify(errorMessage(error), 'error');
    } finally {
      setUploading(false);
    }
  }

  async function handleExport() {
    setExporting(true);
    try {
      const response = await exportExcel({ ...(clientId ? { cliente_id: clientId } : {}), ...(month ? { mes: month } : {}) });
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'lancamentos.xlsx';
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      notify(errorMessage(error), 'error');
    } finally {
      setExporting(false);
    }
  }

  async function handleRun() {
    setRunning(true);
    try {
      const job = await executarJob(clientId || undefined);
      notify(job.status === 'completed' ? 'Triagem concluída.' : 'A triagem terminou com falha.', job.status === 'completed' ? 'success' : 'error');
      snapshot.reload();
    } catch (error) {
      notify(errorMessage(error), 'error');
    } finally {
      setRunning(false);
    }
  }

  const dados = snapshot.data?.metricas;
  const recentes = snapshot.data?.recentes ?? [];
  const historico = dados?.historico_diario ?? [];
  const maiorDia = Math.max(1, ...historico.map((dia) => dia.aprovados + dia.revisao + dia.erro));
  const emRevisao = dados?.aguardando_revisao ?? 0;
  const aprovados = (dados?.aprovados_auto ?? 0) + (dados?.aprovados_humano ?? 0);

  return (
    <div className="overview">
      <PageHeader title="Visão geral" description={selected?.nome ?? 'Todos os clientes'} actions={
        <>
          <Button variant="secondary" icon={Play} loading={running} onClick={() => void handleRun()} data-testid="button-run-job">
            Executar triagem
          </Button>
          <Button variant="primary" icon={Upload} loading={uploading} data-testid="button-upload" onClick={() => {
            if (!selected?.ativo) notify('Selecione um cliente ativo no menu para enviar um documento.', 'warning');
            else fileRef.current?.click();
          }}>Enviar documento</Button>
          <input ref={fileRef} type="file" className="visually-hidden" tabIndex={-1} aria-label="Arquivo PDF ou XML"
            accept=".pdf,.xml" onChange={(event) => void handleUpload(event)} data-testid="upload-input" />
        </>
      } />

      {snapshot.error ? <ErrorState message={snapshot.error} onRetry={snapshot.reload} /> : null}
      {!dados && !snapshot.error ? <div aria-label="Carregando indicadores" aria-busy="true"><Skeleton height="220px" /></div> : null}
      {dados ? (
        <>
          <section className="overview-queue" aria-label="Fila de revisão">
            <div className="queue-symbol"><Inbox size={23} aria-hidden /></div>
            <div>
              <h2>{emRevisao === 0 ? 'Fila de revisão em dia' : `${formatNumber(emRevisao)} ${emRevisao === 1 ? 'documento aguarda' : 'documentos aguardam'} revisão`}</h2>
              <p>{emRevisao ? 'Confira os campos extraídos antes de aprovar.' : 'Os documentos que exigirem conferência aparecerão aqui.'}</p>
            </div>
            <Button variant="secondary" icon={ArrowRight} onClick={() => navigate('review')}>Abrir fila</Button>
          </section>

          <dl className="overview-metrics" aria-label="Indicadores">
            <div><dt>Documentos recebidos</dt><dd>{formatNumber(dados.total_processados)}</dd><small>Todos os status</small></div>
            <div><dt>Aprovados</dt><dd>{formatNumber(aprovados)}</dd><small>{dados.aprovados_auto} no robô · {dados.aprovados_humano} na revisão</small></div>
            <div><dt>Automação</dt><dd>{Math.round(dados.taxa_automacao_pct)}%</dd><small>Aprovados automaticamente</small></div>
            <div><dt>Com erro</dt><dd>{formatNumber(dados.com_erro)}</dd><small>Exigem nova análise</small></div>
          </dl>

          <div className="overview-detail">
            <section className="overview-panel" aria-labelledby="recent-title">
              <header><h2 id="recent-title">Documentos recentes</h2><Button variant="ghost" size="sm" onClick={() => navigate('documents')}>Ver todos</Button></header>
              {recentes.length ? (
                <ul className="overview-files">
                  {recentes.map((doc) => {
                    const status = statusMeta(doc.status);
                    return (
                      <li key={doc.id}>
                        <button type="button" className="recent-file" onClick={() => navigate('review', doc.id)}>
                          <span className="file-symbol"><FileText size={16} aria-hidden /></span>
                          <span className="file-title"><strong>{doc.nome_arquivo}</strong><small>{tipoShort(doc.tipo)} · {formatShortDay(doc.recebido_em)}</small></span>
                          <Badge tone={status.tone}>{status.label}</Badge>
                          <ArrowRight size={14} aria-hidden />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="overview-empty">Envie um PDF ou XML para ver o primeiro resultado.</p>}
            </section>

            <section className="overview-panel overview-activity" aria-labelledby="activity-title">
              <header><h2 id="activity-title">Resultados por dia</h2></header>
              {historico.length ? (
                <>
                  <p>Aprovações, revisões e erros por data de entrada.</p>
                  <ul className="activity-bars">
                    {historico.slice(-7).map((dia) => (
                      <li key={dia.data}>
                        <span>{formatShortDay(dia.data)}</span>
                        <div className="activity-track" aria-hidden>
                          <span style={{ width: `${(dia.aprovados + dia.revisao + dia.erro) / maiorDia * 100}%` }} />
                        </div>
                        <strong aria-label={`${dia.aprovados} aprovados, ${dia.revisao} em revisão, ${dia.erro} com erro`}>{dia.aprovados + dia.revisao + dia.erro}</strong>
                      </li>
                    ))}
                  </ul>
                </>
              ) : <p className="overview-empty">A atividade aparece após a primeira triagem.</p>}
              <div className="overview-export">
                <CheckCircle2 size={17} aria-hidden />
                <div>
                  <h3>Exportar lançamentos</h3>
                  <label htmlFor="export-month">Mês de competência</label>
                  <div className="export-controls">
                    <input id="export-month" type="month" lang="pt-BR" value={month} onChange={(event) => setMonth(event.target.value)} />
                    <Button variant="secondary" icon={Download} loading={exporting} onClick={() => void handleExport()} data-testid="button-export-excel">Baixar Excel</Button>
                  </div>
                  {!month ? <small>Todos os meses</small> : null}
                </div>
              </div>
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
