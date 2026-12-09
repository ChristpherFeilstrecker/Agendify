-- ------------------------------------------------------------
-- 43. Tutoriais por tópico (vídeo curto por componente, não um
--     vídeo gigante por aba) + casos de suporte para virar
--     tutorial. Decisão do Christopher em 2026-12-09.
-- ------------------------------------------------------------

create table if not exists tutoriais_videos (
  id uuid primary key default gen_random_uuid(),
  chave text not null,
  topico text not null,
  video_url text not null,
  atualizado_em timestamptz not null default now(),
  unique (chave, topico)
);

insert into tutoriais_videos (chave, topico, video_url)
select chave, 'principal', video_url from tutoriais where video_url is not null
on conflict (chave, topico) do nothing;

create table if not exists suporte_casos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid references empresas (id) on delete cascade,
  usuario_admin_id text,
  aba text,
  topico text,
  duvida text not null,
  resposta_ia text,
  status text not null default 'aberto' check (status in ('aberto', 'resolvido', 'video_criado')),
  resposta text,
  criado_em timestamptz not null default now(),
  resolvido_em timestamptz
);
