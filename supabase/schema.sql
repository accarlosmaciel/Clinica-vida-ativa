-- ============================================================================
-- Clínica Vida Ativa — Script SQL Completo para Supabase (PostgreSQL)
-- Projeto Supabase Ref: ravkrrgoebupprvfzcoj
-- Como usar:
--   1. Acesse Supabase Dashboard -> SQL Editor -> New Query
--   2. Cole todo este script e clique em "Run"
--   3. Script 100% idempotente (pode ser reexecutado sem duplicar dados)
-- ============================================================================

-- 1. Usuários e Profissionais (Recepção, Fisioterapeutas, Admin e Painel TV)
CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'RECEPCAO', 'FISIOTERAPEUTA', 'TV')),
  specialty TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Salas e Consultórios
CREATE TABLE IF NOT EXISTS public.rooms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  description TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Cadastro Rápido de Pacientes
CREATE TABLE IF NOT EXISTS public.patients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cpf TEXT,
  phone TEXT,
  birth_date TEXT,
  default_priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (default_priority IN ('PRIORITARIO', 'AGENDADO', 'NORMAL')),
  default_priority_reason TEXT CHECK (
    default_priority_reason IS NULL
    OR default_priority_reason IN ('IDOSO', 'GESTANTE', 'PCD', 'LACTANTE', 'CRIANCA_COLO', 'AGENDADO', 'OUTRO')
  ),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_patients_name ON public.patients (name);

-- 4. Configurações da Fila Híbrida, Anti-Espera e Painel TV
CREATE TABLE IF NOT EXISTS public.queue_settings (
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

-- 5. Senhas / Fila de Atendimento
CREATE TABLE IF NOT EXISTS public.tickets (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  patient_id TEXT REFERENCES public.patients(id) ON DELETE SET NULL,
  patient_name TEXT NOT NULL,
  priority_type TEXT NOT NULL CHECK (priority_type IN ('PRIORITARIO', 'AGENDADO', 'NORMAL')),
  priority_reason TEXT CHECK (
    priority_reason IS NULL
    OR priority_reason IN ('IDOSO', 'GESTANTE', 'PCD', 'LACTANTE', 'CRIANCA_COLO', 'AGENDADO', 'OUTRO')
  ),
  scheduled_time TIMESTAMPTZ,
  assigned_physio_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  room_id TEXT REFERENCES public.rooms(id) ON DELETE SET NULL,
  called_by_physio_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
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

CREATE INDEX IF NOT EXISTS idx_tickets_status ON public.tickets (status);
CREATE INDEX IF NOT EXISTS idx_tickets_created_at ON public.tickets (created_at);
CREATE INDEX IF NOT EXISTS idx_tickets_assigned_physio ON public.tickets (assigned_physio_id);

-- 6. Histórico / Auditoria de Eventos de Cada Senha
CREATE TABLE IF NOT EXISTS public.ticket_events (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  ticket_code TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_user_id TEXT,
  actor_name TEXT,
  room_id TEXT,
  room_name TEXT,
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ticket_events_created_at ON public.ticket_events (created_at DESC);

-- 7. Controle de Idempotência para Sincronização Offline (Outbox)
CREATE TABLE IF NOT EXISTS public.processed_mutations (
  client_mutation_id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  result_status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Contadores Diários de Senhas (N-001, P-001, A-001)
CREATE TABLE IF NOT EXISTS public.daily_counters (
  counter_key TEXT PRIMARY KEY,
  seq INTEGER NOT NULL DEFAULT 0
);

-- ============================================================================
-- Dados Iniciais (Seed Idempotente)
-- Senhas de demonstração compatíveis com scrypt (apps/api/src/security.ts):
--   admin@vidaativa.com    -> admin123
--   recepcao@vidaativa.com -> recepcao123
--   rafael@vidaativa.com   -> fisio123
--   camila@vidaativa.com   -> fisio123
--   tv@vidaativa.com       -> tv123
-- ============================================================================

INSERT INTO public.queue_settings (
  id, clinic_name, max_recalls, priority_quota_before_normal,
  normal_aging_minutes, scheduled_grace_minutes,
  tv_sound_enabled, tv_voice_enabled, tv_show_patient_name, consecutive_priority_calls
) VALUES (
  'default', 'Clínica Vida Ativa', 2, 2, 30, 15, TRUE, TRUE, TRUE, 0
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.users (id, name, email, password_hash, role, specialty, active) VALUES
  (
    'usr-admin',
    'Coordenação Vida Ativa',
    'admin@vidaativa.com',
    '0daea28e981105b8d2b290456ccc1556:a69b94ee251d517a807e181dd540daac079510a4e99c6826b85ffcc4e06a2e2f331b709c74758e68773969f9ef9fbb9999e739726896d0e3fb1e934d17fcd86c',
    'ADMIN',
    'Gestão Clínica',
    TRUE
  ),
  (
    'usr-recepcao',
    'Juliana Recepção',
    'recepcao@vidaativa.com',
    '9346d47d36b953744515fe427633aa0f:d0e5ab864c9aaf1ecefbbfc8a2d93aa30e195e373a8a1396c8608c1085d225119e419095e72dde431419c6f710d4a0ad6463b3ed78d33b8327e15a971e7d643e',
    'RECEPCAO',
    NULL,
    TRUE
  ),
  (
    'usr-fisio-1',
    'Dr. Rafael Mendes',
    'rafael@vidaativa.com',
    '3ad9d2f416dde988e71e673522c00c08:7c5d0418beabe2a63ee93cf905b322e7e3a48f402c359b00f479472dd1d87adffd088bee30208b05a099e21a9c2e8a954e8e039fb7fe01c6dc43157805b6fdf3',
    'FISIOTERAPEUTA',
    'Ortopedia e Traumatologia',
    TRUE
  ),
  (
    'usr-fisio-2',
    'Dra. Camila Souza',
    'camila@vidaativa.com',
    '2c448176df62c24d7cc4cff70f665a15:320bd23b9c751b10ddc7c203f50abff97c5557692a6f1cf07c8aa13c150f7487c79be99f555a4f81b3cd165d08f4ea226838a82523cf90383434846e55d5328d',
    'FISIOTERAPEUTA',
    'Pilates Clínico e Postural',
    TRUE
  ),
  (
    'usr-tv',
    'Painel TV Recepção',
    'tv@vidaativa.com',
    '2b2d05da81c0492313984ef2a9bbb4c4:c849c00623449bffc9f04da8e96e25656cb4aef08b1cd4c4b98a0e1de7f72f1622b24a7aeaf41a55ba7b08bc5e1591c9502f41c05d37901e2fae6bec2136706b',
    'TV',
    NULL,
    TRUE
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.rooms (id, name, code, description, active) VALUES
  ('room-1', 'Sala 01 - Ortopedia', 'SALA 01', 'Avaliação e cinesioterapia', TRUE),
  ('room-2', 'Sala 02 - Eletroterapia', 'SALA 02', 'Ultrassom, TENS e laser', TRUE),
  ('room-3', 'Box 03 - Reabilitação', 'BOX 03', 'Mobilidade e fortalecimento', TRUE),
  ('room-4', 'Estúdio Pilates', 'PILATES', 'Reabilitação postural', TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.patients (id, name, cpf, phone, birth_date, default_priority, default_priority_reason, notes) VALUES
  ('pat-1', 'Dona Helena Ferreira', '123.456.789-00', '(11) 98765-4321', '1952-04-12', 'PRIORITARIO', 'IDOSO', 'Pós-operatório de joelho direito'),
  ('pat-2', 'Marcos Vinicius Lima', '234.567.890-11', '(11) 99123-4567', '1988-09-23', 'NORMAL', NULL, 'Lombalgia crônica'),
  ('pat-3', 'Beatriz Almeida Costa', '345.678.901-22', '(11) 97654-3210', '1993-01-17', 'AGENDADO', 'AGENDADO', 'Sessão de Pilates Clínico')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.tickets (
  id, code, patient_id, patient_name, priority_type, priority_reason,
  scheduled_time, assigned_physio_id, status, call_count, version, created_at, updated_at
) VALUES
  ('tkt-seed-1', 'N-001', 'pat-2', 'Marcos Vinicius Lima', 'NORMAL', NULL, NULL, NULL, 'AGUARDANDO', 0, 1, NOW() - INTERVAL '18 minutes', NOW() - INTERVAL '18 minutes'),
  ('tkt-seed-2', 'P-001', 'pat-1', 'Dona Helena Ferreira', 'PRIORITARIO', 'IDOSO', NULL, NULL, 'AGUARDANDO', 0, 1, NOW() - INTERVAL '12 minutes', NOW() - INTERVAL '12 minutes'),
  ('tkt-seed-3', 'A-001', 'pat-3', 'Beatriz Almeida Costa', 'AGENDADO', 'AGENDADO', NOW() + INTERVAL '5 minutes', 'usr-fisio-2', 'AGUARDANDO', 0, 1, NOW() - INTERVAL '5 minutes', NOW() - INTERVAL '5 minutes')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.daily_counters (counter_key, seq) VALUES
  (TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD') || ':NORMAL', 1),
  (TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD') || ':PRIORITARIO', 1),
  (TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD') || ':AGENDADO', 1)
ON CONFLICT (counter_key) DO NOTHING;

INSERT INTO public.ticket_events (id, ticket_id, ticket_code, action, actor_user_id, actor_name, details, created_at) VALUES
  ('evt-seed-1', 'tkt-seed-1', 'N-001', 'CREATED', 'usr-recepcao', 'Juliana Recepção', 'Senha inicial de demonstração', NOW() - INTERVAL '18 minutes')
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- Segurança Supabase (Row Level Security)
-- Bloqueia leitura/escrita pública direta via PostgREST (sb_publishable_*),
-- mantendo acesso completo pelo back-end Node/Express via DATABASE_URL.
-- ============================================================================
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.queue_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processed_mutations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_counters ENABLE ROW LEVEL SECURITY;

