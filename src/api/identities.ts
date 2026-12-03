import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';

const operadores = z.record(z.string().regex(/^[a-f0-9]{64}$/), z.discriminatedUnion('role', [
  z.object({ role: z.literal('operator'), id: z.string().trim().min(1).max(100) }),
  z.object({ role: z.enum(['reviewer', 'viewer']), id: z.string().trim().min(1).max(100), clienteId: z.string().uuid() }),
]));

export async function autenticarIdentidade(arquivo: string, token: string) {
  if (token.length < 32 || token.length > 512) return null;
  const identidades = operadores.parse(JSON.parse(await readFile(arquivo, 'utf8')));
  return identidades[createHash('sha256').update(token).digest('hex')] ?? null;
}
