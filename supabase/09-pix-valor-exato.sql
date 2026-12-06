-- ============================================================
-- Agendify — 09: Pix com valor exato gerado pelo sistema
-- Rode no SQL Editor do Supabase (depois do 08).
--
-- A empresa cadastra só a chave Pix (+ nome do recebedor e
-- cidade, como constam no banco). O sistema monta o código
-- copia e cola (padrão BR Code do Banco Central) com o valor
-- exato de cada agendamento — ou da soma de vários — e desenha
-- o QR Code na hora. Quem paga não digita valor nenhum.
-- A confirmação do pagamento continua manual (a empresa marca
-- "pago" na agenda); confirmação automática exigiria API de
-- banco/PSP e fica para um plano futuro.
-- ============================================================

alter table empresas
  add column if not exists pix_chave text,
  add column if not exists pix_nome_recebedor text,
  add column if not exists pix_cidade text;

alter table plataforma_config
  add column if not exists pix_chave text,
  add column if not exists pix_nome_recebedor text,
  add column if not exists pix_cidade text;

alter table agendamentos
  add column if not exists pago boolean not null default false,
  add column if not exists pago_em timestamptz;
