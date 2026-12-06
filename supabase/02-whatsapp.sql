-- ============================================================
-- Agendify — script 02: WhatsApp de cada empresa
-- Data: 2026-12-05 · Rodar no Supabase: SQL Editor > New query
-- > colar este arquivo > Run (pode usar "Run without RLS").
--
-- Por que existe: os envios (confirmação, lembretes) saem pelo
-- WhatsApp DE CADA EMPRESA, então o banco precisa guardar:
--  1. o telefone WhatsApp da empresa (empresas.whatsapp_telefone);
--  2. como esse número está conectado (whatsapp_conexoes);
--  3. a fila/log das mensagens (whatsapp_mensagens).
--
-- Segurança: token de acesso NÃO fica em texto puro aqui.
-- whatsapp_conexoes.token_ref guarda só uma referência; o token
-- de verdade fica no cofre/ambiente do servidor da API.
-- ============================================================

-- 1. Telefone WhatsApp da empresa (só dígitos, com DDI: 55...).
alter table empresas
  add column if not exists whatsapp_telefone text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'empresas_whatsapp_telefone_formato'
  ) then
    alter table empresas
      add constraint empresas_whatsapp_telefone_formato
      check (whatsapp_telefone is null or whatsapp_telefone ~ '^[0-9]{10,15}$');
  end if;
end $$;

-- Um número de WhatsApp pertence a uma única empresa.
create unique index if not exists empresas_whatsapp_telefone_unico
  on empresas (whatsapp_telefone)
  where whatsapp_telefone is not null;

-- 2. Conexão do WhatsApp da empresa (uma por empresa).
--    provedor 'meta_cloud' = API oficial da Meta (recomendado).
--    'evolution'/'zapi' = conexão não oficial via WhatsApp Web
--    (sem tarifa da Meta, mas com risco de banimento do número).
create table if not exists whatsapp_conexoes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null unique references empresas(id) on delete cascade,
  provedor text not null default 'meta_cloud'
    check (provedor in ('meta_cloud', 'evolution', 'zapi')),
  meta_phone_number_id text,     -- ID do número na Meta (Cloud API)
  meta_waba_id text,             -- ID da conta WhatsApp Business (WABA)
  instancia_id text,             -- instância Evolution/Z-API, se for o caso
  token_ref text,                -- referência do token no cofre do servidor
  status text not null default 'nao_conectado'
    check (status in ('nao_conectado', 'conectado', 'erro', 'desconectado')),
  conectado_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- 3. Fila e histórico de mensagens enviadas pelo WhatsApp da empresa.
--    A API cria a linha (status 'pendente'); quem envia marca
--    'enviada'/'falhou' com o ID da Meta e o erro, se houver.
create table if not exists whatsapp_mensagens (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  agendamento_id uuid references agendamentos(id) on delete set null,
  cliente_id uuid references clientes(id) on delete set null,
  telefone_destino text not null,        -- só dígitos, com DDI
  tipo text not null
    check (tipo in ('confirmacao', 'lembrete_1_dia', 'lembrete_manha', 'link_agendamento', 'suporte_escalado')),
  template_nome text,                    -- template aprovado na Meta (fora da janela de 24h)
  parametros jsonb not null default '{}'::jsonb,
  status text not null default 'pendente'
    check (status in ('pendente', 'enviada', 'entregue', 'falhou', 'cancelada')),
  provedor_mensagem_id text,
  erro text,
  agendado_para timestamptz not null default now(),
  enviado_em timestamptz,
  criado_em timestamptz not null default now()
);

create index if not exists idx_whatsapp_mensagens_fila
  on whatsapp_mensagens (status, agendado_para);
create index if not exists idx_whatsapp_mensagens_empresa
  on whatsapp_mensagens (empresa_id, criado_em desc);
create index if not exists idx_whatsapp_mensagens_agendamento
  on whatsapp_mensagens (agendamento_id);
