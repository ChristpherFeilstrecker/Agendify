-- Script 62: fluxo guiado do Atendente IA (menu → profissional → serviço → IA)
-- Guarda a etapa da conversa guiada por botões em ia_conversas.fluxo.
alter table ia_conversas add column if not exists fluxo jsonb;
