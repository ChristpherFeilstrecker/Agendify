-- 17-login-profissional.sql
-- Liga o login (usuarios_admin) à profissional correspondente,
-- para mostrar na aba Profissionais qual usuário é de quem,
-- ajustar permissões e trocar a senha dela pelo admin.

alter table usuarios_admin
  add column if not exists profissional_id uuid references profissionais(id) on delete set null;

create index if not exists usuarios_admin_profissional_idx
  on usuarios_admin (profissional_id);
