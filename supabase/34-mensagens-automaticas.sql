-- ------------------------------------------------------------
-- 34. Mensagens automáticas de relacionamento:
--     aniversário, retorno (cliente que sumiu) e pedido de
--     avaliação no Google após o atendimento.
--     Decisão do Christopher em 2026-12-08 (itens 2 e 3 da
--     lista de diferenciais dos concorrentes).
-- ------------------------------------------------------------

alter table clientes
  add column if not exists data_nascimento date;

alter table empresas
  add column if not exists aniversario_ativo boolean not null default false,
  add column if not exists retorno_ativo boolean not null default false,
  add column if not exists retorno_dias integer not null default 45
    check (retorno_dias between 7 and 365),
  add column if not exists avaliacao_ativo boolean not null default false,
  add column if not exists avaliacao_horas_apos integer not null default 3
    check (avaliacao_horas_apos between 1 and 72),
  add column if not exists google_avaliacao_url text;

-- Registro de envios automáticos: evita repetir a mesma
-- mensagem (aniversário 1x/ano, retorno 1x/30 dias,
-- avaliação 1x/90 dias por cliente).
create table if not exists mensagens_automaticas_log (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  cliente_id uuid not null references clientes(id) on delete cascade,
  agendamento_id uuid references agendamentos(id) on delete set null,
  tipo text not null check (tipo in ('aniversario', 'retorno', 'avaliacao')),
  enviado_em timestamptz not null default now()
);

create index if not exists mensagens_automaticas_log_idx
  on mensagens_automaticas_log (empresa_id, cliente_id, tipo, enviado_em desc);

alter table mensagens_automaticas_log enable row level security;
