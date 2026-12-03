import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, ScanLine } from 'lucide-react';
import type { Cliente } from '../../types';
import {
  errorMessage,
  getHealth,
  listClientes,
  offlineHealthSnapshot,
  type HealthSnapshot,
} from './api';
import { AppShell } from './components/Layout';
import {
  Button,
  InlineNote,
  ToastViewport,
  type NotifyFn,
  type ToastItem,
  type ToastTone,
} from './components/ui';
import { ClientesPage } from './pages/Clientes';
import { DashboardPage } from './pages/Dashboard';
import { DocumentsPage } from './pages/Documents';
import { JobsPage } from './pages/Jobs';
import { ReviewPage } from './pages/Review';
import { SettingsPage } from './pages/Settings';
import { isPageKey, type PageKey } from './routes';

const CLIENT_STORAGE_KEY = 'rpa.cliente.selecionado';

interface Route {
  page: PageKey;
  id?: string;
}

function parseHash(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '').replace(/\/+$/, '');
  const [pagePart, idPart] = raw.split('/');
  const page = pagePart && isPageKey(pagePart) ? pagePart : 'dashboard';
  return {
    page,
    id: idPart ? decodeURIComponent(idPart) : undefined,
  };
}

function routeToHash(page: PageKey, id?: string): string {
  return `#/${page}${id ? `/${encodeURIComponent(id)}` : ''}`;
}

function readStoredCliente(): string {
  try {
    return window.localStorage.getItem(CLIENT_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function App() {
  const [token, setToken] = useState(() => sessionStorage.getItem('rpa_auth_token') ?? '');
  if (token) return <Workspace sair={() => {
    sessionStorage.removeItem('rpa_auth_token');
    setToken('');
  }} />;
  return (
    <main className="auth-screen"><section className="auth-panel" aria-labelledby="access-title">
      <div className="queue-symbol"><ScanLine size={23} aria-hidden /></div><h1 id="access-title">Triagem Contábil</h1><p>Informe o token de acesso deste ambiente para abrir o painel.</p>
      <form onSubmit={(event) => {
        event.preventDefault();
        const valor = String(new FormData(event.currentTarget).get('token') ?? '').trim();
        if (!valor) return;
        sessionStorage.setItem('rpa_auth_token', valor);
        setToken(valor);
      }}>
        <label htmlFor="access-token">Token de acesso</label>
        <input id="access-token" name="token" type="password" autoComplete="off" required />
        <Button type="submit">Entrar</Button>
      </form>
    </section>
    </main>
  );
}

function Workspace({ sair }: { sair: () => void }) {
  const [route, setRoute] = useState<Route>(() => parseHash());
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [clientesLoading, setClientesLoading] = useState(true);
  const [clientesError, setClientesError] = useState<string | null>(null);
  const [clienteId, setClienteId] = useState<string>(() => readStoredCliente());
  const [refreshToken, setRefreshToken] = useState(0);
  const [health, setHealth] = useState<HealthSnapshot | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeq = useRef(0);
  const timers = useRef<number[]>([]);

  const notify: NotifyFn = useCallback<NotifyFn>((message, tone: ToastTone = 'info') => {
    toastSeq.current += 1;
    const id = toastSeq.current;
    setToasts((current) => [...current, { id, message, tone }]);
    const timer = window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 5200);
    timers.current.push(timer);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  useEffect(
    () => () => {
      timers.current.forEach((timer) => window.clearTimeout(timer));
    },
    [],
  );

  const navigate = useCallback((page: PageKey, id?: string) => {
    const hash = routeToHash(page, id);
    if (window.location.hash === hash) {
      setRoute({ page, id });
    } else {
      window.location.hash = hash;
    }
    setMobileOpen(false);
  }, []);

  useEffect(() => {
    if (!window.location.hash) {
      window.history.replaceState(null, '', routeToHash(parseHash().page));
    }
    setRoute(parseHash());
    const onHashChange = () => {
      setRoute(parseHash());
      setMobileOpen(false);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const loadClientes = useCallback(async () => {
    setClientesLoading(true);
    setClientesError(null);
    try {
      const list = await listClientes();
      setClientes(list);
      setClienteId((current) => {
        if (current && list.some((cliente) => cliente.id === current)) return current;
        return '';
      });
    } catch (error) {
      setClientesError(errorMessage(error));
    } finally {
      setClientesLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadClientes();
  }, [loadClientes]);

  const refreshHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      setHealth(await getHealth());
    } catch (error) {
      setHealth(offlineHealthSnapshot(errorMessage(error)));
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
    const timer = window.setInterval(() => {
      void refreshHealth();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [refreshHealth]);

  const refresh = useCallback(() => {
    setRefreshToken((token) => token + 1);
  }, []);

  const handleClientChange = useCallback(
    (id: string) => {
      setClienteId(id);
      try {
        if (id) window.localStorage.setItem(CLIENT_STORAGE_KEY, id);
        else window.localStorage.removeItem(CLIENT_STORAGE_KEY);
      } catch {
        // Armazenamento indisponível: segue apenas com o estado em memória.
      }
      if (route.id) {
        navigate(route.page);
      }
      refresh();
    },
    [navigate, refresh, route.id, route.page],
  );

  const handleReloadClientes = useCallback(async () => {
    await loadClientes();
    refresh();
  }, [loadClientes, refresh]);

  const selectedCliente = clientes.find((cliente) => cliente.id === clienteId) ?? null;
  const effectiveClientId = clienteId || selectedCliente?.id || '';

  const closeMobile = useCallback(() => setMobileOpen(false), []);

  const clientBanner = clientesError ? (
    <InlineNote
      tone="danger"
      title="Não foi possível carregar os clientes"
      action={
        <Button size="sm" icon={RefreshCw} onClick={() => void loadClientes()}>
          Tentar novamente
        </Button>
      }
    >
      {clientesError} <Button size="sm" onClick={sair}>Trocar token</Button>
    </InlineNote>
  ) : null;

  const content = (() => {
    switch (route.page) {
      case 'review':
        return (
          <ReviewPage
            clientId={effectiveClientId}
            detailId={route.id}
            refreshToken={refreshToken}
            notify={notify}
            navigate={navigate}
          />
        );
      case 'documents':
        return (
          <DocumentsPage clientId={effectiveClientId} refreshToken={refreshToken} navigate={navigate} />
        );
      case 'clientes':
        return (
          <ClientesPage
            clientes={clientes}
            loading={clientesLoading}
            error={clientesError}
            onReload={handleReloadClientes}
            notify={notify}
            onSelectClient={handleClientChange}
            navigate={navigate}
          />
        );
      case 'jobs':
        return <JobsPage clientId={effectiveClientId} refreshToken={refreshToken} notify={notify} />;
      case 'settings':
        return (
          <SettingsPage
            health={health}
            loading={healthLoading}
            onRefresh={refreshHealth}
            clientId={effectiveClientId}
            clientes={clientes}
          />
        );
      case 'dashboard':
      default:
        return (
          <DashboardPage
            clientId={effectiveClientId}
            clientes={clientes}
            refreshToken={refreshToken}
            notify={notify}
            navigate={navigate}
          />
        );
    }
  })();

  return (
    <>
      <AppShell
        page={route.page}
        clientes={clientes}
        clientId={effectiveClientId}
        onClientChange={handleClientChange}
        health={health}
        healthLoading={healthLoading}
        onRefresh={() => void refreshHealth()}
        onNavigate={(page) => navigate(page)}
        mobileOpen={mobileOpen}
        onToggleMobile={() => setMobileOpen((open) => !open)}
        onCloseMobile={closeMobile}
        onSignOut={sair}
      >
        {clientBanner}
        {content}
      </AppShell>
      <ToastViewport items={toasts} onDismiss={dismissToast} />
    </>
  );
}
