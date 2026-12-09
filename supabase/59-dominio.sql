-- Script 59 — Domínio próprio do salão (R$ 40/ano via PlinWeb).
-- empresas: domínio escolhido, tipo ('plinweb' = registrado pela
-- PlinWeb e renovado na mensalidade; 'proprio' = a cliente já tinha
-- e a PlinWeb só configura), vencimento e lembretes de renovação.
-- pagamentos_assinatura: valor_dominio separa os R$ 40 na fatura.
alter table empresas
  add column if not exists dominio text,
  add column if not exists dominio_tipo text,
  add column if not exists dominio_vencimento date,
  add column if not exists dominio_pendente boolean not null default false,
  add column if not exists dominio_lembrete_14 boolean not null default false,
  add column if not exists dominio_lembrete_7 boolean not null default false;

alter table pagamentos_assinatura
  add column if not exists valor_dominio numeric(10,2) not null default 0;
