-- ============================================================
-- Agendify — script 04: janela de 24h do WhatsApp
-- Data: 2026-12-05 · Rodar depois dos scripts 01, 02 e 03.
--
-- Por que existe: na API oficial da Meta, a empresa só pode
-- responder com texto livre (mensagem de serviço, grátis até
-- 1.000/mês por número) dentro de 24h depois da última
-- mensagem DO CLIENTE. Fora da janela, só template de
-- utilidade (R$ 0,035). Para a API saber em qual caso está,
-- ela registra aqui a última mensagem de cada cliente,
-- recebida pelo webhook da Meta.
-- ============================================================

create table if not exists whatsapp_conversas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  telefone_cliente text not null,        -- só dígitos, com DDI
  cliente_id uuid references clientes(id) on delete set null,
  ultima_mensagem_cliente_em timestamptz not null,
  janela_ate timestamptz not null,       -- ultima_mensagem_cliente_em + 24h
  ultima_resposta_automatica_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (empresa_id, telefone_cliente)
);

create index if not exists idx_whatsapp_conversas_empresa_janela
  on whatsapp_conversas (empresa_id, janela_ate);
