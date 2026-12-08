-- Script 26: permissões de abas por profissional
-- O master da empresa define quais abas cada profissional pode ver.
-- Pagamento e Equipe nunca aparecem para profissionais (regra no código).
-- Rode no SQL Editor do Supabase.

alter table usuarios_admin
  add column if not exists abas_permitidas text[] not null
  default array['agenda', 'folgas', 'perfil', 'suporte'];

-- Quem já podia ver o financeiro mantém o acesso à aba Financeiro.
update usuarios_admin
set abas_permitidas = array['agenda', 'folgas', 'perfil', 'suporte', 'financeiro']
where papel = 'profissional' and pode_ver_financeiro = true;
