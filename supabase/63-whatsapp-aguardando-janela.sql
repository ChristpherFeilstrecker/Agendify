-- Proteção da confirmação: novo status para mensagens que aguardam
-- a janela de 24h abrir (template falhou fora da janela).
alter table whatsapp_mensagens drop constraint if exists whatsapp_mensagens_status_check;
alter table whatsapp_mensagens add constraint whatsapp_mensagens_status_check
  check (status in ('pendente', 'enviada', 'entregue', 'falhou', 'cancelada', 'aguardando_janela'));
