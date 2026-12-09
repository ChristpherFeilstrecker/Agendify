-- Script 51: WhatsApp "perguntar antes de enviar o link" + número compartilhado das demos
-- Salão Teste e Academia Teste usam o número da plataforma; a conversa pergunta
-- qual empresa e se a pessoa quer agendar, em vez de mandar o link direto.

alter table public.empresas
  add column if not exists whatsapp_modo text not null default 'link'
  check (whatsapp_modo in ('link', 'perguntar'));

create table if not exists public.whatsapp_conversas_compartilhadas (
  id uuid primary key default gen_random_uuid(),
  phone_number_id text not null,
  telefone_cliente text not null,
  empresa_escolhida_id uuid references public.empresas(id) on delete set null,
  estado text not null default 'aguardando_empresa'
    check (estado in ('aguardando_empresa', 'aguardando_agendar', 'link_enviado')),
  ultima_mensagem_cliente_em timestamptz not null default now(),
  janela_ate timestamptz not null default now(),
  ultima_pergunta_em timestamptz,
  ultimo_message_id text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (phone_number_id, telefone_cliente)
);

-- Empresas de teste (demo) não conversam nem mandam lembrete: o código
-- suprime link/lembretes/automáticas para demo=true; só a confirmação sai.
-- (whatsapp_modo 'perguntar' fica para empresas reais que ligarem no admin.)

-- As demos compartilham o número da plataforma: a unicidade de
-- whatsapp_telefone vale só para empresas reais (demos podem repetir).
alter table public.empresas
  drop constraint if exists empresas_whatsapp_telefone_unico;

create unique index if not exists empresas_whatsapp_telefone_unico_reais
  on public.empresas (whatsapp_telefone)
  where demo = false and whatsapp_telefone is not null;

-- Academia Teste usa o número da plataforma (mesmo do Salão Teste) para
-- confirmações e conversas. O número exibido vira o da plataforma.
update public.empresas
set whatsapp_telefone = '5551989477910'
where slug = 'academia-teste';

insert into public.whatsapp_conexoes (empresa_id, provedor, meta_phone_number_id, status, conectado_em, atualizado_em)
select id, 'meta_cloud', '1481971938332455', 'conectado', now(), now()
from public.empresas
where slug = 'academia-teste'
on conflict (empresa_id) do update
set meta_phone_number_id = excluded.meta_phone_number_id,
    status = 'conectado',
    atualizado_em = now();

notify pgrst, 'reload schema';
