-- ============================================================
-- Agendify — script 06: botões de confirmação no WhatsApp
-- Data: 2026-12-05 · Rodar DEPOIS dos scripts 01 a 05.
-- Supabase: SQL Editor > New query > colar > Run
-- (pode usar "Run without RLS").
--
-- Ideia (Christopher): a confirmação do agendamento leva os
-- botões [Confirmar presença] e [Não fui eu]; os lembretes,
-- [Confirmar presença] e [Preciso cancelar]. Se o cliente
-- digitou o telefone errado e um terceiro recebe a mensagem,
-- ele toca "Não fui eu", o agendamento é cancelado
-- (telefone_incorreto), o horário libera e o salão é avisado.
-- (O título do botão é curto porque a Meta limita a 20
-- caracteres por botão.)
--
-- O que entra:
--  1. agendamentos: presença confirmada e motivo do
--     cancelamento feito pelo WhatsApp.
--  2. whatsapp_mensagens: novo tipo 'resposta' (resposta
--     automática ao clique, ex.: agradecimento).
-- ============================================================

-- 1. Presença e cancelamento pelo WhatsApp.
alter table agendamentos
  add column if not exists presenca_confirmada boolean not null default false;
alter table agendamentos
  add column if not exists confirmado_em timestamptz;
alter table agendamentos
  add column if not exists cancelado_motivo text;
alter table agendamentos
  add column if not exists cancelado_em timestamptz;

-- 2. Tipo 'resposta' na fila de mensagens (recria o check).
alter table whatsapp_mensagens
  drop constraint if exists whatsapp_mensagens_tipo_check;
alter table whatsapp_mensagens
  add constraint whatsapp_mensagens_tipo_check
  check (tipo in ('confirmacao', 'lembrete_1_dia', 'lembrete_manha', 'link_agendamento', 'suporte_escalado', 'resposta'));
