-- PIN de registro do número da Lia na Cloud API (modo sistema)
alter table plataforma_config add column if not exists lia_pin text;
