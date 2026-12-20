import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { PGlite as PGliteType } from '@electric-sql/pglite';
import pg from 'pg';
import { hashPassword } from './security.js';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbClient {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

export interface Database extends DbClient {
  withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  dialect: 'postgres' | 'pglite';
}

export async function createDatabase(options?: {
  databaseUrl?: string;
  pgliteDir?: string;
  inMemory?: boolean;
}): Promise<Database> {
  const databaseUrl = options?.databaseUrl ?? process.env.DATABASE_URL ?? process.env.DIRECT_URL;

  if (databaseUrl && !options?.inMemory) {
    const parsedUrl = new URL(databaseUrl);
    parsedUrl.searchParams.delete('pgbouncer');
    const isLocalHost =
      parsedUrl.hostname === 'localhost' ||
      parsedUrl.hostname === '127.0.0.1' ||
      parsedUrl.hostname === '::1';

    const pool = new pg.Pool({
      connectionString: parsedUrl.toString(),
      ssl: isLocalHost ? undefined : { rejectUnauthorized: false },
      max: process.env.VERCEL ? 3 : 10,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
    });
    await pool.query('SELECT 1');

    const db: Database = {
      dialect: 'postgres',
      async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
        const res = await pool.query(sql, params);
        return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
      },
      async withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const tx: DbClient = {
            async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
              const res = await client.query(sql, params);
              return { rows: res.rows as R[], rowCount: res.rowCount ?? res.rows.length };
            },
          };
          const out = await fn(tx);
          await client.query('COMMIT');
          return out;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      },
      async close(): Promise<void> {
        await pool.end();
      },
    };

    const tableCheck = await db.query<{ tbl: string | null }>(
      "SELECT to_regclass('public.users') AS tbl"
    );
    if (!tableCheck.rows[0]?.tbl) {
      await runMigrations(db);
    }
    await seedInitialData(db);
    return db;
  }

  // Embedded PostgreSQL (PGlite) for zero-setup local dev & tests
  const { PGlite } = await import('@electric-sql/pglite');
  let pglite: PGliteType;
  if (options?.inMemory) {
    pglite = new PGlite();
  } else {
    const defaultDir = process.env.VERCEL ? '/tmp/.pglite-data' : '.pglite-data';
    const dir = path.resolve(options?.pgliteDir ?? process.env.PGLITE_DATA_DIR ?? defaultDir);
    fs.mkdirSync(dir, { recursive: true });
    pglite = new PGlite(dir);
  }
  await pglite.waitReady;

  const db: Database = {
    dialect: 'pglite',
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
      const res = await pglite.query<T>(sql, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    async withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
      return pglite.transaction(async (txClient) => {
        const tx: DbClient = {
          async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
            const res = await txClient.query<R>(sql, params);
            return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
          },
        };
        return fn(tx);
      });
    },
    async close(): Promise<void> {
      await pglite.close();
    },
  };

  await runMigrations(db);
  await seedInitialData(db);
  return db;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'RECEPCAO', 'FISIOTERAPEUTA', 'TV')),
  specialty TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  description TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS patients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cpf TEXT,
  phone TEXT,
  birth_date TEXT,
  default_priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (default_priority IN ('PRIORITARIO', 'AGENDADO', 'NORMAL')),
  default_priority_reason TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS queue_settings (
  id TEXT PRIMARY KEY,
  clinic_name TEXT NOT NULL DEFAULT 'Clínica Vida Ativa',
  max_recalls INTEGER NOT NULL DEFAULT 2,
  priority_quota_before_normal INTEGER NOT NULL DEFAULT 2,
  normal_aging_minutes INTEGER NOT NULL DEFAULT 30,
  scheduled_grace_minutes INTEGER NOT NULL DEFAULT 15,
  tv_sound_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  tv_voice_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  tv_show_patient_name BOOLEAN NOT NULL DEFAULT TRUE,
  consecutive_priority_calls INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  patient_id TEXT REFERENCES patients(id) ON DELETE SET NULL,
  patient_name TEXT NOT NULL,
  priority_type TEXT NOT NULL CHECK (priority_type IN ('PRIORITARIO', 'AGENDADO', 'NORMAL')),
  priority_reason TEXT,
  scheduled_time TIMESTAMPTZ,
  assigned_physio_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL,
  called_by_physio_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('AGUARDANDO', 'CHAMANDO', 'EM_ATENDIMENTO', 'FINALIZADO', 'AUSENTE', 'CANCELADO')),
  call_count INTEGER NOT NULL DEFAULT 0,
  manual_order INTEGER,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  called_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_created_at ON tickets(created_at);

CREATE TABLE IF NOT EXISTS ticket_events (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  ticket_code TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_user_id TEXT,
  actor_name TEXT,
  room_id TEXT,
  room_name TEXT,
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ticket_events_created_at ON ticket_events(created_at DESC);

CREATE TABLE IF NOT EXISTS processed_mutations (
  client_mutation_id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  result_status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS daily_counters (
  counter_key TEXT PRIMARY KEY,
  seq INTEGER NOT NULL DEFAULT 0
);
`;

async function runMigrations(db: Database): Promise<void> {
  const statements = SCHEMA_SQL.split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const stmt of statements) {
    await db.query(stmt);
  }
}

async function seedInitialData(db: Database): Promise<void> {
  const existingUsers = await db.query<{ count: string | number }>('SELECT COUNT(*) as count FROM users');
  if (Number(existingUsers.rows[0]?.count ?? 0) > 0) {
    return;
  }

  await db.withTransaction(async (tx) => {
    await tx.query(
      `INSERT INTO queue_settings (
        id, clinic_name, max_recalls, priority_quota_before_normal,
        normal_aging_minutes, scheduled_grace_minutes,
        tv_sound_enabled, tv_voice_enabled, tv_show_patient_name, consecutive_priority_calls
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (id) DO NOTHING`,
      ['default', 'Clínica Vida Ativa', 2, 2, 30, 15, true, true, true, 0]
    );

    const demoUsers = [
      {
        id: 'usr-admin',
        name: 'Coordenação Vida Ativa',
        email: 'admin@vidaativa.com',
        password: 'admin123',
        role: 'ADMIN',
        specialty: 'Gestão Clínica',
      },
      {
        id: 'usr-recepcao',
        name: 'Juliana Recepção',
        email: 'recepcao@vidaativa.com',
        password: 'recepcao123',
        role: 'RECEPCAO',
        specialty: null,
      },
      {
        id: 'usr-fisio-1',
        name: 'Dr. Rafael Mendes',
        email: 'rafael@vidaativa.com',
        password: 'fisio123',
        role: 'FISIOTERAPEUTA',
        specialty: 'Ortopedia e Traumatologia',
      },
      {
        id: 'usr-fisio-2',
        name: 'Dra. Camila Souza',
        email: 'camila@vidaativa.com',
        password: 'fisio123',
        role: 'FISIOTERAPEUTA',
        specialty: 'Pilates Clínico e Postural',
      },
      {
        id: 'usr-tv',
        name: 'Painel TV Recepção',
        email: 'tv@vidaativa.com',
        password: 'tv123',
        role: 'TV',
        specialty: null,
      },
    ];

    for (const u of demoUsers) {
      await tx.query(
        `INSERT INTO users (id, name, email, password_hash, role, specialty, active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
        [u.id, u.name, u.email, hashPassword(u.password), u.role, u.specialty]
      );
    }

    const demoRooms = [
      { id: 'room-1', name: 'Sala 01 - Ortopedia', code: 'SALA 01', description: 'Avaliação e cinesioterapia' },
      { id: 'room-2', name: 'Sala 02 - Eletroterapia', code: 'SALA 02', description: 'Ultrassom, TENS e laser' },
      { id: 'room-3', name: 'Box 03 - Reabilitação', code: 'BOX 03', description: 'Mobilidade e fortalecimento' },
      { id: 'room-4', name: 'Estúdio Pilates', code: 'PILATES', description: 'Reabilitação postural' },
    ];

    for (const r of demoRooms) {
      await tx.query(
        `INSERT INTO rooms (id, name, code, description, active) VALUES ($1, $2, $3, $4, TRUE)`,
        [r.id, r.name, r.code, r.description]
      );
    }

    const demoPatients = [
      {
        id: 'pat-1',
        name: 'Dona Helena Ferreira',
        cpf: '123.456.789-00',
        phone: '(11) 98765-4321',
        birthDate: '1952-04-12',
        defaultPriority: 'PRIORITARIO',
        defaultPriorityReason: 'IDOSO',
        notes: 'Pós-operatório de joelho direito',
      },
      {
        id: 'pat-2',
        name: 'Marcos Vinicius Lima',
        cpf: '234.567.890-11',
        phone: '(11) 99123-4567',
        birthDate: '1988-09-23',
        defaultPriority: 'NORMAL',
        defaultPriorityReason: null,
        notes: 'Lombalgia crônica',
      },
      {
        id: 'pat-3',
        name: 'Beatriz Almeida Costa',
        cpf: '345.678.901-22',
        phone: '(11) 97654-3210',
        birthDate: '1993-01-17',
        defaultPriority: 'AGENDADO',
        defaultPriorityReason: 'AGENDADO',
        notes: 'Sessão de Pilates Clínico',
      },
    ];

    for (const p of demoPatients) {
      await tx.query(
        `INSERT INTO patients (id, name, cpf, phone, birth_date, default_priority, default_priority_reason, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [p.id, p.name, p.cpf, p.phone, p.birthDate, p.defaultPriority, p.defaultPriorityReason, p.notes]
      );
    }

    // Seed 3 initial waiting tickets for immediate demonstration
    const now = new Date();
    const t1Created = new Date(now.getTime() - 18 * 60000).toISOString();
    const t2Created = new Date(now.getTime() - 12 * 60000).toISOString();
    const t3Created = new Date(now.getTime() - 5 * 60000).toISOString();
    const t3Sched = new Date(now.getTime() + 5 * 60000).toISOString();

    await tx.query(
      `INSERT INTO tickets (id, code, patient_id, patient_name, priority_type, priority_reason, scheduled_time, assigned_physio_id, status, call_count, version, created_at, updated_at)
       VALUES
       ($1, 'N-001', 'pat-2', 'Marcos Vinicius Lima', 'NORMAL', NULL, NULL, NULL, 'AGUARDANDO', 0, 1, $2, $2),
       ($3, 'P-001', 'pat-1', 'Dona Helena Ferreira', 'PRIORITARIO', 'IDOSO', NULL, NULL, 'AGUARDANDO', 0, 1, $4, $4),
       ($5, 'A-001', 'pat-3', 'Beatriz Almeida Costa', 'AGENDADO', 'AGENDADO', $6, 'usr-fisio-2', 'AGUARDANDO', 0, 1, $7, $7)`,
      ['tkt-seed-1', t1Created, 'tkt-seed-2', t2Created, 'tkt-seed-3', t3Sched, t3Created]
    );

    const todayKey = now.toISOString().slice(0, 10);
    await tx.query(
      `INSERT INTO daily_counters (counter_key, seq) VALUES ($1, 1), ($2, 1), ($3, 1)`,
      [`${todayKey}:NORMAL`, `${todayKey}:PRIORITARIO`, `${todayKey}:AGENDADO`]
    );

    await tx.query(
      `INSERT INTO ticket_events (id, ticket_id, ticket_code, action, actor_user_id, actor_name, details, created_at)
       VALUES ($1, 'tkt-seed-1', 'N-001', 'CREATED', 'usr-recepcao', 'Juliana Recepção', 'Senha inicial de demonstração', $2)`,
      [crypto.randomUUID(), t1Created]
    );
  });
}
