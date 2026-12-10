-- Script 66 — três tipos de empresa (Horários, Turmas, Loja) + comércio com vitrine.
-- Tipos: agendamento (Horários), turmas (aulas em turma), loja (só produtos),
-- comercio (balcão V2 + vitrine online). Entrega/retirada nas reservas de produtos.

alter table public.empresas drop constraint if exists empresas_tipo_check;
alter table public.empresas
  add constraint empresas_tipo_check
  check (tipo in ('agendamento', 'turmas', 'loja', 'comercio'));

-- Configuração de entrega da vitrine (loja e comércio).
alter table public.empresas
  add column if not exists entrega_ativo boolean not null default false,
  add column if not exists taxa_entrega numeric not null default 0,
  add column if not exists frete_gratis_acima numeric,
  add column if not exists vitrine_ativa boolean not null default false;

-- Entrega ou retirada na reserva de produtos.
alter table public.produto_reservas
  add column if not exists entrega_tipo text not null default 'retirada'
    check (entrega_tipo in ('retirada', 'entrega')),
  add column if not exists endereco text,
  add column if not exists taxa_entrega numeric not null default 0;

-- Itens de reserva vindos do catálogo do comércio (V2).
alter table public.produto_reserva_itens
  add column if not exists produto_comercio_id uuid references public.produtos_comercio (id) on delete set null;

-- Produto do comércio disponível na vitrine online.
alter table public.produtos_comercio
  add column if not exists disponivel_venda boolean not null default false,
  add column if not exists imagem_url text;

notify pgrst, 'reload schema';
