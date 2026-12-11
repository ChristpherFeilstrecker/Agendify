-- Script 67: tipos de mensagem do WhatsApp usados pelo sistema
-- (Atendente IA, boas-vindas, cobrança, mensagens automáticas, lista de espera).
-- Sem isto, o insert dessas mensagens é recusado em silêncio.

alter table public.whatsapp_mensagens
  drop constraint if exists whatsapp_mensagens_tipo_check;
alter table public.whatsapp_mensagens
  add constraint whatsapp_mensagens_tipo_check
  check (tipo in (
    'confirmacao', 'lembrete_1_dia', 'lembrete_manha', 'link_agendamento',
    'suporte_escalado', 'resposta', 'oferta_vaga', 'atendente_ia',
    'boas_vindas', 'cobranca_mensalidade', 'aniversario', 'retorno',
    'avaliacao', 'lista_espera_aceita'
  ));

notify pgrst, 'reload schema';
