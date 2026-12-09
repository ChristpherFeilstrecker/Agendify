-- ------------------------------------------------------------
-- 33. Sinal via Pix com confirmação automática (Woovi/OpenPix)
--     Decisão do Christopher em 2026-12-08: PSP Woovi; a subconta
--     do salão é identificada pela chave Pix já cadastrada.
--     O agendamento com sinal nasce 'agendado' (segura o horário
--     pela trava de sobreposição existente) com
--     sinal_status='aguardando'; sem pagamento no prazo, vira
--     'cancelado' (motivo 'sinal_expirado') e libera o horário.
-- ------------------------------------------------------------

alter table empresas
  add column if not exists sinal_ativo boolean not null default false,
  add column if not exists sinal_tipo text not null default 'fixo'
    check (sinal_tipo in ('fixo', 'percentual')),
  add column if not exists sinal_valor numeric(10,2) not null default 15.00
    check (sinal_valor >= 0),
  add column if not exists sinal_prazo_min integer not null default 15
    check (sinal_prazo_min between 5 and 60),
  add column if not exists sinal_devolucao_horas integer not null default 24
    check (sinal_devolucao_horas between 0 and 168),
  add column if not exists woovi_subconta_criada boolean not null default false;

alter table agendamentos
  add column if not exists sinal_valor numeric(10,2),
  add column if not exists sinal_status text
    check (sinal_status in ('aguardando', 'pago', 'expirado', 'devolvido', 'retido')),
  add column if not exists sinal_expira_em timestamptz,
  add column if not exists sinal_pago_em timestamptz,
  add column if not exists sinal_devolvido_em timestamptz;

-- Trilha completa de cada cobrança Pix do sinal (conciliação).
create table if not exists pagamentos_pix (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  agendamento_id uuid references agendamentos(id) on delete set null,
  correlation_id text not null unique,      -- id da cobrança na Woovi (= agendamento)
  valor numeric(10,2) not null check (valor > 0),
  taxa numeric(10,2),                       -- taxa do PSP quando confirmada
  e2e_id text,                              -- endToEndId do Pix pago
  status text not null default 'aguardando'
    check (status in ('aguardando', 'pago', 'expirado', 'devolvido', 'falhou')),
  br_code text,                             -- Pix copia e cola
  qr_code_image text,                       -- imagem do QR (data URI ou URL)
  expira_em timestamptz,
  pago_em timestamptz,
  devolvido_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists pagamentos_pix_empresa_idx
  on pagamentos_pix (empresa_id, criado_em desc);
create index if not exists pagamentos_pix_aguardando_idx
  on pagamentos_pix (expira_em) where (status = 'aguardando');

-- Varredura rápida dos sinais vencidos.
create index if not exists agendamentos_sinal_aguardando_idx
  on agendamentos (sinal_expira_em) where (sinal_status = 'aguardando');

-- RLS no mesmo padrão do script 31 (a API usa service_role).
alter table pagamentos_pix enable row level security;
