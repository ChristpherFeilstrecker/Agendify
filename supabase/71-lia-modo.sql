-- Script 71: modo da Lia (desativado | figurix | agendamento)
alter table plataforma_config add column if not exists lia_modo text not null default 'agendamento';
notify pgrst, 'reload schema';
