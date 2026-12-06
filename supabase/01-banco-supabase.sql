-- ============================================================
-- Site de agendamento para salões de beleza — Banco de dados
-- Postgres / Supabase (plano gratuito) — script 01
-- Data: 2026-12-05 · Status: RASCUNHO pronto para revisar,
--   baseado só na especificação fechada em
--   workspace/projects/site-agendamento-beleza/ESPECIFICACAO.md
-- Como usar: no Supabase, depois de criar o projeto,
--   vá em SQL Editor > New query, cole este arquivo e clique Run.
--   Não é preciso enviar senha nenhuma para o Dovakin.
-- ============================================================

-- uuid: gen_random_uuid() já existe no Postgres 13+ / Supabase.

-- ------------------------------------------------------------
-- 1. empresas — uma linha por salão/empresa (multi-tenant).
--    O slug é o <nome-da-empresa> da URL: /<empresa>
-- ------------------------------------------------------------
create table if not exists empresas (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,              -- ex.: 'salao-da-maria' (minúsculo, sem espaços)
  nome_exibicao text not null,            -- nome como aparece no login
  imagem_url text,                        -- logo/imagem enviada no admin
  cor_primaria text,                      -- cores escolhidas no admin (ex.: '#7C3AED')
  cor_secundaria text,
  plano text not null default 'basico'
    check (plano in ('basico', 'intermediario', 'completo')),
  whatsapp_telefone text
    check (whatsapp_telefone is null or whatsapp_telefone ~ '^[0-9]{10,15}$'), -- WhatsApp da empresa (só dígitos, com DDI); os envios saem por este número
  lembrete_1_dia_ativo boolean not null default true,  -- toggle: lembrete 1 dia antes (Intermediário/Completo)
  lembrete_manha_ativo boolean not null default true,  -- toggle: lembrete na manhã do dia (Intermediário/Completo)
  pix_qr_code_url text,                   -- imagem do QR Code cadastrada no admin
  pix_copia_cola text,                    -- código copia e cola do Pix
  criado_em timestamptz not null default now()
);

-- ------------------------------------------------------------
-- 2. usuarios_admin — acesso ao /admin/<empresa>
--    Níveis: 'master' (um fixo por empresa, criado pelo
--    Christopher) e 'profissional' (criado pelo master).
--    senha_hash: guardar SÓ o hash, nunca a senha em texto.
--    A recuperação "esqueci minha senha" usa o e-mail aqui.
-- ------------------------------------------------------------
create table if not exists usuarios_admin (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  nome_usuario text not null,
  email text not null,
  senha_hash text not null,
  papel text not null default 'profissional'
    check (papel in ('master', 'profissional')),
  pode_ver_outros_profissionais boolean not null default false,
  pode_ver_financeiro boolean not null default false,
  criado_em timestamptz not null default now(),
  unique (empresa_id, nome_usuario),
  unique (empresa_id, email)
);
-- Só um master por empresa (os demais são profissionais).
create unique index if not exists usuarios_admin_um_master_por_empresa
  on usuarios_admin (empresa_id) where papel = 'master';

-- ------------------------------------------------------------
-- 3. profissionais — funcionários do salão
-- ------------------------------------------------------------
create table if not exists profissionais (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  nome text not null,
  foto_url text,                          -- opcional; sem foto, mostra só o nome
  especialidade text,                     -- ex.: 'coloração', 'manicure e pedicure'
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- ------------------------------------------------------------
-- 4. servicos — preço e duração cadastrados no admin
-- ------------------------------------------------------------
create table if not exists servicos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  nome text not null,
  descricao text,
  foto_url text,
  preco numeric(10,2) not null check (preco >= 0),
  duracao_minutos integer not null check (duracao_minutos > 0),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- Um serviço pode ser feito por vários profissionais e um
-- profissional faz vários serviços (escolha na mesma página).
create table if not exists profissional_servicos (
  profissional_id uuid not null references profissionais(id) on delete cascade,
  servico_id uuid not null references servicos(id) on delete cascade,
  primary key (profissional_id, servico_id)
);

-- ------------------------------------------------------------
-- 5. produtos e custo por serviço (financeiro / plano Completo)
-- ------------------------------------------------------------
create table if not exists produtos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  nome text not null,
  custo numeric(10,2) not null default 0 check (custo >= 0),
  criado_em timestamptz not null default now()
);

create table if not exists servico_produtos (
  servico_id uuid not null references servicos(id) on delete cascade,
  produto_id uuid not null references produtos(id) on delete cascade,
  quantidade numeric(10,2) not null default 1 check (quantidade > 0),
  primary key (servico_id, produto_id)
);

-- ------------------------------------------------------------
-- 6. clientes — login só com nome + telefone, sem senha.
--    O telefone é a chave: guardar SÓ dígitos, ex.: '11999999999'
--    (a máscara (11) 99999-9999 é só exibição no front).
--    Único POR EMPRESA: o mesmo telefone pode ser cliente
--    de dois salões diferentes, com cadastros separados.
--    Na 1ª vez cria com o nome digitado; depois, busca pelo
--    telefone e reutiliza o id, mesmo que o nome venha errado.
-- ------------------------------------------------------------
create table if not exists clientes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  nome text not null,
  telefone text not null,                 -- só dígitos
  criado_em timestamptz not null default now(),
  unique (empresa_id, telefone)
);

-- ------------------------------------------------------------
-- 7. horarios_trabalho — horários de cada profissional
--    dia_semana: 0 = domingo ... 6 = sábado
-- ------------------------------------------------------------
create table if not exists horarios_trabalho (
  id uuid primary key default gen_random_uuid(),
  profissional_id uuid not null references profissionais(id) on delete cascade,
  dia_semana integer not null check (dia_semana between 0 and 6),
  hora_inicio time not null,
  hora_fim time not null,
  unique (profissional_id, dia_semana, hora_inicio),
  check (hora_fim > hora_inicio)
);

-- ------------------------------------------------------------
-- 8. agendamentos — o coração do sistema
--    data_hora_fim = início + duração do serviço (a API calcula
--    e grava os dois; o banco só garante fim > início).
--    status: o financeiro conta só 'concluido'.
--    comissao_valor: taxa/comissão do salão quando o profissional
--    é terceirizado (opcional, por empresa); 0 quando não há.
-- ------------------------------------------------------------
create table if not exists agendamentos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  cliente_id uuid not null references clientes(id) on delete restrict,
  profissional_id uuid not null references profissionais(id) on delete restrict,
  servico_id uuid not null references servicos(id) on delete restrict,
  data_hora_inicio timestamptz not null,
  data_hora_fim timestamptz not null,
  status text not null default 'agendado'
    check (status in ('agendado', 'concluido', 'cancelado', 'faltou')),
  preco_cobrado numeric(10,2),           -- preço do serviço na hora do agendamento
  comissao_valor numeric(10,2) not null default 0 check (comissao_valor >= 0),
  presenca_confirmada boolean not null default false, -- cliente tocou "Confirmar presença" no WhatsApp
  confirmado_em timestamptz,
  cancelado_motivo text,                 -- ex.: 'telefone_incorreto', 'cancelado_pelo_cliente'
  cancelado_em timestamptz,
  criado_em timestamptz not null default now(),
  check (data_hora_fim > data_hora_inicio)
);

-- Evita dois agendamentos sobrepostos do mesmo profissional.
-- É uma CONSTRAINT de exclusão (não um índice comum): um índice
-- GiST sozinho não impediria a sobreposição.
create extension if not exists btree_gist;
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'agendamentos_sem_sobreposicao'
  ) then
    alter table agendamentos
      add constraint agendamentos_sem_sobreposicao
      exclude using gist (
        profissional_id with =,
        tstzrange(data_hora_inicio, data_hora_fim) with &&
      ) where (status = 'agendado');
  end if;
end $$;

-- ------------------------------------------------------------
-- 9. historico_chat — aba de Suporte no admin
--    (a resposta da IA e o escalonamento para o WhatsApp do
--    Christopher são feitos pela aplicação, não pelo banco)
-- ------------------------------------------------------------
create table if not exists historico_chat (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  usuario_admin_id uuid references usuarios_admin(id) on delete set null,
  mensagem text not null,
  resposta text,
  criado_em timestamptz not null default now()
);

-- ------------------------------------------------------------
-- 10. WhatsApp de cada empresa (script 02 incorporado)
--     Os envios saem pelo número de cada empresa: o telefone
--     fica em empresas.whatsapp_telefone, a conexão aqui e a
--     fila/log de mensagens em whatsapp_mensagens. O token de
--     acesso não fica em texto puro (token_ref = referência).
-- ------------------------------------------------------------
create unique index if not exists empresas_whatsapp_telefone_unico
  on empresas (whatsapp_telefone)
  where whatsapp_telefone is not null;

create table if not exists whatsapp_conexoes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null unique references empresas(id) on delete cascade,
  provedor text not null default 'meta_cloud'
    check (provedor in ('meta_cloud', 'evolution', 'zapi')),
  meta_phone_number_id text,
  meta_waba_id text,
  instancia_id text,
  token_ref text,
  status text not null default 'nao_conectado'
    check (status in ('nao_conectado', 'conectado', 'erro', 'desconectado')),
  conectado_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists whatsapp_mensagens (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  agendamento_id uuid references agendamentos(id) on delete set null,
  cliente_id uuid references clientes(id) on delete set null,
  telefone_destino text not null,
  tipo text not null
    check (tipo in ('confirmacao', 'lembrete_1_dia', 'lembrete_manha', 'link_agendamento', 'suporte_escalado', 'resposta')),
  template_nome text,
  categoria text
    check (categoria in ('servico', 'utilidade')), -- servico: 1.000 grátis/mês; utilidade: R$ 0,04
  custo_estimado numeric(10,4) not null default 0,
  entregue_em timestamptz,                -- entrega confirmada pelo webhook da Meta (só entregue conta no fechamento)
  meta_categoria text,                    -- status.pricing.category da Meta (service/utility/...)
  meta_billable boolean,                  -- status.pricing.billable da Meta
  custo_real numeric(10,4),               -- custo real após o fechamento do mês (repasse à empresa)
  parametros jsonb not null default '{}'::jsonb,
  status text not null default 'pendente'
    check (status in ('pendente', 'enviada', 'entregue', 'falhou', 'cancelada')),
  provedor_mensagem_id text,
  erro text,
  agendado_para timestamptz not null default now(),
  enviado_em timestamptz,
  criado_em timestamptz not null default now()
);

-- ------------------------------------------------------------
-- 11. Plataforma: master geral, pagamento da assinatura e
--     notificações (script 03 incorporado)
--     Os dados de recebimento do Christopher (QR Pix, copia e
--     cola, e-mail, WhatsApp) ficam em plataforma_config — ele
--     NÃO é uma empresa na tabela empresas.
-- ------------------------------------------------------------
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

create table if not exists plataforma_admins (
  id uuid primary key default gen_random_uuid(),
  nome_usuario text not null unique,
  email text not null unique,
  senha_hash text not null,
  criado_em timestamptz not null default now()
);

create table if not exists pagamentos_assinatura (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  competencia date not null,             -- 1º dia do mês
  valor numeric(10,2) not null check (valor >= 0), -- TOTAL: valor_plano + valor_whatsapp
  valor_plano numeric(10,2),             -- preço do plano na competência
  valor_whatsapp numeric(10,2) not null default 0, -- fechamento do WhatsApp do mês anterior (repasse sem margem)
  whatsapp_detalhes jsonb not null default '{}'::jsonb, -- breakdown do fechamento (mês, pagas, custo)
  fechado_em timestamptz,                -- quando o fechamento foi gravado
  status text not null default 'aguardando_pagamento'
    check (status in ('aguardando_pagamento', 'aguardando_confirmacao', 'confirmado', 'recusado')),
  comprovante_path text,                 -- caminho no bucket privado 'comprovantes'
  pago_em timestamptz,
  confirmado_em timestamptz,
  confirmado_por uuid references plataforma_admins(id) on delete set null,
  observacao text,
  criado_em timestamptz not null default now(),
  unique (empresa_id, competencia)
);

create table if not exists notificacoes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  tipo text not null,
  titulo text not null,
  mensagem text not null,
  lida boolean not null default false,
  criado_em timestamptz not null default now()
);

insert into storage.buckets (id, name, public)
values ('comprovantes', 'comprovantes', false)
on conflict (id) do nothing;

-- ------------------------------------------------------------
-- Índices para as consultas mais comuns da API
-- ------------------------------------------------------------
create index if not exists idx_profissionais_empresa on profissionais (empresa_id);
create index if not exists idx_servicos_empresa on servicos (empresa_id);
create index if not exists idx_clientes_empresa_telefone on clientes (empresa_id, telefone);
create index if not exists idx_agendamentos_empresa_data on agendamentos (empresa_id, data_hora_inicio);
create index if not exists idx_agendamentos_profissional_data on agendamentos (profissional_id, data_hora_inicio);
create index if not exists idx_agendamentos_cliente on agendamentos (cliente_id, data_hora_inicio desc);
create table if not exists whatsapp_conversas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  telefone_cliente text not null,
  cliente_id uuid references clientes(id) on delete set null,
  ultima_mensagem_cliente_em timestamptz not null,
  janela_ate timestamptz not null,
  ultima_resposta_automatica_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (empresa_id, telefone_cliente)
);

create index if not exists idx_whatsapp_conversas_empresa_janela on whatsapp_conversas (empresa_id, janela_ate);
create index if not exists idx_whatsapp_mensagens_fila on whatsapp_mensagens (status, agendado_para);
create index if not exists idx_whatsapp_mensagens_empresa on whatsapp_mensagens (empresa_id, criado_em desc);
create index if not exists idx_whatsapp_mensagens_agendamento on whatsapp_mensagens (agendamento_id);
create index if not exists idx_whatsapp_mensagens_provedor on whatsapp_mensagens (provedor_mensagem_id);
create index if not exists idx_whatsapp_mensagens_entregues on whatsapp_mensagens (empresa_id, status, entregue_em);
create index if not exists idx_pagamentos_empresa on pagamentos_assinatura (empresa_id, competencia desc);
create index if not exists idx_pagamentos_status on pagamentos_assinatura (status, competencia);
create index if not exists idx_notificacoes_empresa on notificacoes (empresa_id, lida, criado_em desc);

-- ------------------------------------------------------------
-- Notas / o que ficou DE FORA de propósito
-- - Row Level Security (RLS) do Supabase: NÃO ativado aqui.
--   Ativar depois, quando a API/auth estiver definida, para não
--   bloquear as primeiras consultas de teste.
-- - WhatsApp (confirmação, lembretes, suporte): os envios saem
--   pelo número de cada empresa (empresas.whatsapp_telefone).
--   Caminho recomendado: API oficial da Meta (Cloud API), com
--   templates de utilidade. Evolution/Z-API ficam como opção
--   não oficial registrada em whatsapp_conexoes.provedor.
--   Lembretes têm toggles por empresa (lembrete_1_dia_ativo /
--   lembrete_manha_ativo) e só existem no Intermediário/Completo;
--   o custo estimado de cada mensagem fica em
--   whatsapp_mensagens.categoria/custo_estimado.
-- - Assinatura das empresas: mensalidade em
--   pagamentos_assinatura, com comprovante no bucket privado
--   'comprovantes' e confirmação manual no painel master.
--   Os dados de recebimento do Christopher ficam em
--   plataforma_config (ele não é uma empresa).
-- - Botões no WhatsApp: confirmação com [Confirmar presença]
--   e [Não fui eu]; lembretes com [Confirmar presença] e
--   [Preciso cancelar]. O clique chega pelo webhook, valida o
--   telefone do cliente e confirma a presença ou cancela
--   (cancelado_motivo), liberando o horário.
-- - Repasse do WhatsApp: a plataforma paga a Meta e cada
--   empresa reembolsa o uso junto com a mensalidade do mês
--   seguinte (pagamentos_assinatura.valor_plano +
--   valor_whatsapp = valor). O fechamento usa só mensagens
--   ENTREGUES confirmadas pelo webhook (entregue_em,
--   meta_categoria/meta_billable, custo_real).
-- - Planos (2 ou 3, financeiro no Intermediário ou só no
--   Completo): decisão pendente do Christopher. O banco já tem
--   as tabelas de financeiro/produtos/comissão; o que cada plano
--   LIBERA é regra da aplicação, não precisa mudar o banco.
-- - Pix dinâmico (valor exato + notificação de pagamento):
--   plano futuro, precisa de integração com banco/PSP.
--   Por enquanto: QR Code + copia e cola fixos da empresa.
-- ============================================================

-- 19) redefinicoes_senha: pedidos de "esqueci minha senha"
-- (hash do token, validade de 1 hora, uso único).
create table if not exists redefinicoes_senha (
  id uuid primary key default gen_random_uuid(),
  plataforma_admin_id uuid references plataforma_admins(id) on delete cascade,
  usuario_admin_id uuid references usuarios_admin(id) on delete cascade,
  token_hash text not null unique,
  expira_em timestamptz not null,
  usado_em timestamptz,
  criado_em timestamptz not null default now(),
  check (
    (plataforma_admin_id is not null and usuario_admin_id is null)
    or (plataforma_admin_id is null and usuario_admin_id is not null)
  )
);

create index if not exists redefinicoes_senha_token_idx
  on redefinicoes_senha (token_hash);

-- 20) Pix com valor exato gerado pelo sistema + marcação de pago.
alter table empresas
  add column if not exists pix_chave text,
  add column if not exists pix_nome_recebedor text,
  add column if not exists pix_cidade text;

alter table plataforma_config
  add column if not exists pix_chave text,
  add column if not exists pix_nome_recebedor text,
  add column if not exists pix_cidade text;

alter table agendamentos
  add column if not exists pago boolean not null default false,
  add column if not exists pago_em timestamptz;

-- 21) Cortesia (teste) e bloqueio por pendência.
alter table empresas
  add column if not exists teste_meses integer not null default 0,
  add column if not exists primeiro_mes_pago text;

-- 22) Bloqueio manual pelo master.
alter table empresas
  add column if not exists bloqueio_manual boolean not null default false;

-- 23) Limite de absorção de WhatsApp na cortesia (editável no master).
alter table plataforma_config
  add column if not exists limite_absorcao_whatsapp_teste numeric(10,2) not null default 5;

-- 24) Preço e duração por profissional no vínculo.
alter table profissional_servicos
  add column if not exists preco numeric(10,2),
  add column if not exists duracao_minutos int check (duracao_minutos is null or duracao_minutos > 0);
-- ============================================================
-- PlinWeb - Script 14: site da empresa como adicional
-- (R$ 9,90/mês sobre o plano, em qualquer plano)
-- Rode no SQL Editor do Supabase.
-- ============================================================

alter table empresas
  add column if not exists site_adicional_ativo boolean not null default false;

create table if not exists sites_empresa (
  empresa_id uuid primary key references empresas (id) on delete cascade,
  titulo text,
  sobre text,
  foto_capa_url text,
  fotos jsonb not null default '[]'::jsonb,
  instagram text,
  endereco text,
  atualizado_em timestamptz not null default now()
);

alter table pagamentos_assinatura
  add column if not exists valor_site numeric(10,2) not null default 0;
-- ============================================================
-- PlinWeb - Script 15: cobrar o site durante o teste
-- (quando o cliente quer o domínio dele apontando pro site)
-- Rode no SQL Editor do Supabase.
-- ============================================================

alter table empresas
  add column if not exists site_cobrar_no_teste boolean not null default false,
  add column if not exists site_ativado_em timestamptz;
