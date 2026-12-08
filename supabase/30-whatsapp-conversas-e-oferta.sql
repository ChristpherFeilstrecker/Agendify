-- 30-whatsapp-conversas-e-oferta.sql
-- Garante a tabela whatsapp_conversas (janela de 24h do WhatsApp) e
-- libera o tipo 'oferta_vaga' nas mensagens (lista de espera).

create table if not exists public.whatsapp_conversas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  telefone_cliente text not null,
  cliente_id uuid references public.clientes(id) on delete set null,
  ultima_mensagem_cliente_em timestamptz not null,
  janela_ate timestamptz not null,
  ultima_resposta_automatica_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (empresa_id, telefone_cliente)
);

create index if not exists idx_whatsapp_conversas_empresa_janela
  on public.whatsapp_conversas (empresa_id, janela_ate);

alter table public.whatsapp_mensagens
  drop constraint if exists whatsapp_mensagens_tipo_check;
alter table public.whatsapp_mensagens
  add constraint whatsapp_mensagens_tipo_check
  check (tipo in ('confirmacao', 'lembrete_1_dia', 'lembrete_manha', 'link_agendamento', 'suporte_escalado', 'resposta', 'oferta_vaga'));

-- Recarrega o cache de schema da API do Supabase.
notify pgrst, 'reload schema';
