import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

export interface AppConfig {
  nodeEnv: string;
  apiPort: number;
  apiAuthToken: string;
  corsOrigin: string;
  storageDir: string;
  outputDir: string;
  dataDir: string;
  maxFileSizeBytes: number;
  retentionDays: number;
  dbMode: 'local' | 'supabase';
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  imap: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    pass: string;
    mailbox: string;
    allowedSenders: string[];
  };
  smtp: {
    host: string;
    port: number;
    user: string;
    pass: string;
    alertTo: string;
  };
  cronDailySchedule: string;
  confidenceThreshold: number;
  minutesSavedPerDoc: number;
}

export function loadConfig(): AppConfig {
  const maxMb = Number(process.env.MAX_FILE_SIZE_MB ?? '15');
  const allowedSendersRaw = process.env.IMAP_ALLOWED_SENDERS ?? '';

  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    apiPort: Number(process.env.API_PORT ?? '3001'),
    apiAuthToken: process.env.API_AUTH_TOKEN ?? 'dev-local-token-change-in-prod',
    corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
    storageDir: path.resolve(process.env.STORAGE_DIR ?? './storage'),
    outputDir: path.resolve(process.env.OUTPUT_DIR ?? './output'),
    dataDir: path.resolve(process.env.DATA_DIR ?? './data/pglite'),
    maxFileSizeBytes: (Number.isFinite(maxMb) && maxMb > 0 ? maxMb : 15) * 1024 * 1024,
    retentionDays: Number(process.env.RETENTION_DAYS ?? '180'),
    dbMode: process.env.DB_MODE === 'supabase' ? 'supabase' : 'local',
    supabaseUrl: process.env.SUPABASE_URL ?? '',
    supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
    imap: {
      host: process.env.IMAP_HOST ?? '',
      port: Number(process.env.IMAP_PORT ?? '993'),
      secure: process.env.IMAP_SECURE !== 'false',
      user: process.env.IMAP_USER ?? '',
      pass: process.env.IMAP_PASS ?? '',
      mailbox: process.env.IMAP_MAILBOX ?? 'INBOX',
      allowedSenders: allowedSendersRaw
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    },
    smtp: {
      host: process.env.SMTP_HOST ?? '',
      port: Number(process.env.SMTP_PORT ?? '587'),
      user: process.env.SMTP_USER ?? '',
      pass: process.env.SMTP_PASS ?? '',
      alertTo: process.env.ALERT_EMAIL_TO ?? '',
    },
    cronDailySchedule: process.env.CRON_DAILY_SCHEDULE ?? '0 17 * * 1-5',
    confidenceThreshold: Number(process.env.CONFIDENCE_THRESHOLD ?? '0.90'),
    minutesSavedPerDoc: Number(process.env.MINUTES_SAVED_PER_DOC ?? '4'),
  };
}
