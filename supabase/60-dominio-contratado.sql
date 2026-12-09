-- Script 60 — Data de contratação do domínio (controle no Master).
alter table empresas
  add column if not exists dominio_contratado_em timestamptz;
