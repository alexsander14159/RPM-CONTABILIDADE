import { loadConfig } from '../config.js';

const config = loadConfig();
const token = config.apiAuthToken;
const fonte = process.argv[2];
if (fonte && fonte !== 'imap' && fonte !== 'local') throw new Error('Fonte inválida: use imap ou local');
const url = new URL('/api/jobs/run', `http://127.0.0.1:${config.apiPort}`);
if (fonte) url.searchParams.set('fonte', fonte);
const resposta = await fetch(url, {
  method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(600_000),
});
if (!resposta.ok) {
  console.error(`A triagem retornou HTTP ${resposta.status}`);
  process.exitCode = 1;
} else {
  const job = await resposta.json();
  console.log(JSON.stringify(job));
  if (job?.status !== 'completed') process.exitCode = 1;
}
