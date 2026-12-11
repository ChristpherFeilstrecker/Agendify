-- Script 75: "Usar meu número enquanto a Lia não libera"
-- Permite o robô de vendas continuar conversas no número pessoal do
-- Christopher (só contatos da Lia que ele iniciou), enquanto a Meta
-- não aprova a análise do app.
alter table plataforma_config
  add column if not exists vendas_no_meu_numero boolean not null default false;

notify pgrst, 'reload schema';
