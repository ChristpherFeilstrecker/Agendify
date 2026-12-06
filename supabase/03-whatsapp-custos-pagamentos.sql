-- ============================================================
-- Agendify — script 03: custos do WhatsApp, pagamento da
-- assinatura e painel master da plataforma
-- Data: 2026-12-05 · Rodar DEPOIS dos scripts 01 e 02.
-- Supabase: SQL Editor > New query > colar > Run
-- (pode usar "Run without RLS").
--
-- O que entra:
--  1. Toggles dos lembretes por empresa (ligar/desligar).
--  2. Categoria e custo estimado de cada mensagem WhatsApp
--     (para o contador de gastos no admin).
--  3. plataforma_config: dados de recebimento do Christopher
--     (QR Pix, copia e cola, e-mail, WhatsApp). Ele NÃO vira
--     uma "empresa" fake: os dados dele ficam aqui.
--  4. plataforma_admins: login do master geral (/master).
--  5. pagamentos_assinatura: mensalidade ("aluguel") de cada
--     empresa, com upload de comprovante e confirmação manual.
--  6. notificacoes: avisos no admin da empresa (ex.: pop-up
--     "Pagamento confirmado").
--  7. Bucket privado 'comprovantes' no Storage.
-- ============================================================

-- 1. Toggles dos lembretes (Intermediário/Completo; o Básico
--    nunca enfileira lembrete, mesmo com o toggle ligado).
alter table empresas
  add column if not exists lembrete_1_dia_ativo boolean not null default true;
alter table empresas
  add column if not exists lembrete_manha_ativo boolean not null default true;

-- 2. Categoria e custo estimado por mensagem.
--    'servico'  = resposta dentro da janela de 24h (confirmacao):
--                 1.000 grátis/mês por número; depois R$ 0,035.
--    'utilidade'= template fora da janela (lembretes): R$ 0,035
--                 por mensagem entregue (tabela Meta BR 01/10/2026).
--    A API preenche os dois campos ao enfileirar/enviar; o
--    contador do admin soma a partir daqui.
alter table whatsapp_mensagens
  add column if not exists categoria text
    check (categoria in ('servico', 'utilidade'));
alter table whatsapp_mensagens
  add column if not exists custo_estimado numeric(10,4) not null default 0;

-- 3. Configuração da plataforma (singleton: só a linha id=1).
create table if not exists plataforma_config (
  id integer primary key check (id = 1),
  nome_recebedor text,
  email text,
  whatsapp_telefone text,
  pix_qr_code_url text,
  pix_copia_cola text,
  atualizado_em timestamptz not null default now()
);
insert into plataforma_config (id) values (1) on conflict (id) do nothing;

-- 4. Login do master geral (Christopher). senha_hash: só o hash.
create table if not exists plataforma_admins (
  id uuid primary key default gen_random_uuid(),
  nome_usuario text not null unique,
  email text not null unique,
  senha_hash text not null,
  criado_em timestamptz not null default now()
);

-- 5. Mensalidade de cada empresa.
--    competencia = 1º dia do mês (ex.: 2026-12-01).
--    Fluxo: aguardando_pagamento -> empresa envia o comprovante
--    -> aguardando_confirmacao -> Christopher confere no master
--    -> confirmado (ou recusado, com observação).
create table if not exists pagamentos_assinatura (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  competencia date not null,
  valor numeric(10,2) not null check (valor >= 0),
  status text not null default 'aguardando_pagamento'
    check (status in ('aguardando_pagamento', 'aguardando_confirmacao', 'confirmado', 'recusado')),
  comprovante_path text,          -- caminho no bucket 'comprovantes' (não é URL pública)
  pago_em timestamptz,
  confirmado_em timestamptz,
  confirmado_por uuid references plataforma_admins(id) on delete set null,
  observacao text,
  criado_em timestamptz not null default now(),
  unique (empresa_id, competencia)
);

-- 6. Notificações para o admin da empresa (pop-up ao abrir).
create table if not exists notificacoes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  tipo text not null,
  titulo text not null,
  mensagem text not null,
  lida boolean not null default false,
  criado_em timestamptz not null default now()
);

-- Índices das consultas novas.
create index if not exists idx_pagamentos_empresa on pagamentos_assinatura (empresa_id, competencia desc);
create index if not exists idx_pagamentos_status on pagamentos_assinatura (status, competencia);
create index if not exists idx_notificacoes_empresa on notificacoes (empresa_id, lida, criado_em desc);

-- 7. Bucket privado para os comprovantes de pagamento.
--    Acesso só pela API (service_role) com URL assinada temporária.
insert into storage.buckets (id, name, public)
values ('comprovantes', 'comprovantes', false)
on conflict (id) do nothing;
