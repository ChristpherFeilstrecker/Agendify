-- ============================================================
-- Agendify — script 07: dados de teste (primeira empresa)
-- Data: 2026-12-05 · Rodar depois dos scripts 01 a 06.
--
-- ANTES DE RODAR, troque os textos entre aspas:
--   'TROQUE-A-SENHA-DO-ADMIN'    -> senha do admin do salão teste
--   'TROQUE-A-SENHA-DO-MASTER'   -> sua senha do painel /master
--   'seu-email@exemplo.com'      -> seu e-mail (master)
-- As senhas são gravadas só como hash (bcrypt). Não envie
-- essas senhas para ninguém, nem no chat.
-- ============================================================

create extension if not exists pgcrypto;

do $$
declare
  v_empresa uuid;
  v_maria uuid;
  v_ana uuid;
  v_corte uuid;
  v_escova uuid;
  v_manicure uuid;
  v_pedicure uuid;
  d integer;
begin
  -- Empresa de teste (plano completo para testar tudo)
  insert into empresas (slug, nome_exibicao, cor_primaria, cor_secundaria, plano)
  values ('salao-teste', 'Salão Teste', '#7C3AED', '#EC4899', 'completo')
  on conflict (slug) do nothing
  returning id into v_empresa;
  if v_empresa is null then
    select id into v_empresa from empresas where slug = 'salao-teste';
  end if;

  -- Profissionais
  insert into profissionais (empresa_id, nome, especialidade)
  select v_empresa, 'Maria Silva', 'cabeleireira'
  where not exists (select 1 from profissionais where empresa_id = v_empresa and nome = 'Maria Silva')
  returning id into v_maria;
  if v_maria is null then
    select id into v_maria from profissionais where empresa_id = v_empresa and nome = 'Maria Silva';
  end if;

  insert into profissionais (empresa_id, nome, especialidade)
  select v_empresa, 'Ana Souza', 'manicure e pedicure'
  where not exists (select 1 from profissionais where empresa_id = v_empresa and nome = 'Ana Souza')
  returning id into v_ana;
  if v_ana is null then
    select id into v_ana from profissionais where empresa_id = v_empresa and nome = 'Ana Souza';
  end if;

  -- Serviços (preço e duração)
  insert into servicos (empresa_id, nome, preco, duracao_minutos)
  select v_empresa, 'Corte feminino', 60.00, 60
  where not exists (select 1 from servicos where empresa_id = v_empresa and nome = 'Corte feminino')
  returning id into v_corte;
  if v_corte is null then
    select id into v_corte from servicos where empresa_id = v_empresa and nome = 'Corte feminino';
  end if;

  insert into servicos (empresa_id, nome, preco, duracao_minutos)
  select v_empresa, 'Escova', 45.00, 45
  where not exists (select 1 from servicos where empresa_id = v_empresa and nome = 'Escova')
  returning id into v_escova;
  if v_escova is null then
    select id into v_escova from servicos where empresa_id = v_empresa and nome = 'Escova';
  end if;

  insert into servicos (empresa_id, nome, preco, duracao_minutos)
  select v_empresa, 'Manicure', 35.00, 45
  where not exists (select 1 from servicos where empresa_id = v_empresa and nome = 'Manicure')
  returning id into v_manicure;
  if v_manicure is null then
    select id into v_manicure from servicos where empresa_id = v_empresa and nome = 'Manicure';
  end if;

  insert into servicos (empresa_id, nome, preco, duracao_minutos)
  select v_empresa, 'Pedicure', 40.00, 60
  where not exists (select 1 from servicos where empresa_id = v_empresa and nome = 'Pedicure')
  returning id into v_pedicure;
  if v_pedicure is null then
    select id into v_pedicure from servicos where empresa_id = v_empresa and nome = 'Pedicure';
  end if;

  -- Quem faz o quê
  insert into profissional_servicos (profissional_id, servico_id) values
    (v_maria, v_corte), (v_maria, v_escova),
    (v_ana, v_manicure), (v_ana, v_pedicure)
  on conflict do nothing;

  -- Horários: segunda a sexta 09:00-18:00, sábado 09:00-13:00
  -- dia_semana: 0=domingo, 1=segunda ... 6=sábado
  foreach d in array array[1,2,3,4,5] loop
    insert into horarios_trabalho (profissional_id, dia_semana, hora_inicio, hora_fim)
    select v_maria, d, '09:00', '18:00'
    where not exists (select 1 from horarios_trabalho where profissional_id = v_maria and dia_semana = d);
    insert into horarios_trabalho (profissional_id, dia_semana, hora_inicio, hora_fim)
    select v_ana, d, '09:00', '18:00'
    where not exists (select 1 from horarios_trabalho where profissional_id = v_ana and dia_semana = d);
  end loop;
  insert into horarios_trabalho (profissional_id, dia_semana, hora_inicio, hora_fim)
  select v_maria, 6, '09:00', '13:00'
  where not exists (select 1 from horarios_trabalho where profissional_id = v_maria and dia_semana = 6);
  insert into horarios_trabalho (profissional_id, dia_semana, hora_inicio, hora_fim)
  select v_ana, 6, '09:00', '13:00'
  where not exists (select 1 from horarios_trabalho where profissional_id = v_ana and dia_semana = 6);

  -- Login master do salão teste (admin)
  insert into usuarios_admin (empresa_id, nome_usuario, email, senha_hash, papel, pode_ver_outros_profissionais, pode_ver_financeiro)
  select v_empresa, 'admin', 'admin@salao-teste.local', crypt('TROQUE-A-SENHA-DO-ADMIN', gen_salt('bf')), 'master', true, true
  where not exists (select 1 from usuarios_admin where empresa_id = v_empresa and nome_usuario = 'admin');

  -- Seu login do painel geral (/master)
  insert into plataforma_admins (nome_usuario, email, senha_hash)
  select 'christopher', 'seu-email@exemplo.com', crypt('TROQUE-A-SENHA-DO-MASTER', gen_salt('bf'))
  where not exists (select 1 from plataforma_admins where nome_usuario = 'christopher');
end $$;
