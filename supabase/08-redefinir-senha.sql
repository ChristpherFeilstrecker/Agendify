-- ============================================================
-- Agendify — 08: redefinição de senha por e-mail
-- Rode no SQL Editor do Supabase (depois do 07).
--
-- Guarda os pedidos de "esqueci minha senha" dos logins com
-- senha: master geral (plataforma_admins) e usuários da empresa
-- (usuarios_admin). O token enviado por e-mail nunca é gravado
-- em texto puro: só o hash SHA-256 dele. Link válido por 1 hora
-- e de uso único.
-- ============================================================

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
