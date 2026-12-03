import { loadConfig } from '../config.js';

const config = loadConfig();
try {
  const resposta = await fetch(`http://127.0.0.1:${config.apiPort}/api/health`, { signal: AbortSignal.timeout(5000) });
  if (!resposta.ok) throw new Error('API indisponível');
  const body = await resposta.json();
  if (body?.state !== 'ok') throw new Error('Banco indisponível');
  console.log('API e banco saudáveis');
} catch {
  console.error('API ou banco indisponível');
  process.exitCode = 1;
}
