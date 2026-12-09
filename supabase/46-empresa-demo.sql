-- Empresas de demonstração pública (Salão Teste e Academia Teste):
-- a Lia pode compartilhar o acesso (usuário + senha) com interessados.
-- A API protege senha, Pix, WhatsApp e usuários dessas empresas.
alter table empresas add column if not exists demo boolean not null default false;
update empresas set demo = true where slug in ('salao-teste', 'academia-teste');

-- Texto do acesso demo que a Lia envia (editável no Master > Configuração).
alter table plataforma_config add column if not exists demo_acesso_texto text;
