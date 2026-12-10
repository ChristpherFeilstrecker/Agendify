-- Retry automático de confirmações/lembretes: contador de tentativas.
alter table whatsapp_mensagens add column if not exists tentativas int not null default 0;
