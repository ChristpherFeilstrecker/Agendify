-- 27: fila de mensagens da PLATAFORMA (PlinWeb -> empresas clientes)
-- Usada pelos lembretes de cobrança enviados pelo número do Christopher:
-- dia 8 (mensalidade vence dia 10) e dia 15 (bloqueia dia 18).
-- Separada de whatsapp_mensagens (que é empresa -> clientes dela).

create table if not exists plataforma_mensagens (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  tipo text not null, -- lembrete_mensalidade | aviso_bloqueio
  competencia text not null, -- YYYY-MM da mensalidade cobrada
  telefone_destino text not null,
  template_nome text not null,
  parametros jsonb not null default '{}'::jsonb,
  status text not null default 'pendente', -- pendente | enviada | falhou | cancelada
  agendado_para timestamptz not null default now(),
  enviado_em timestamptz,
  meta_message_id text,
  erro text,
  criado_em timestamptz not null default now()
);

create unique index if not exists plataforma_mensagens_unica
  on plataforma_mensagens (empresa_id, tipo, competencia);

create index if not exists plataforma_mensagens_fila
  on plataforma_mensagens (status, agendado_para);

alter table plataforma_mensagens enable row level security;
-- Sem políticas públicas: só a API (service role) acessa, como nas demais tabelas.
