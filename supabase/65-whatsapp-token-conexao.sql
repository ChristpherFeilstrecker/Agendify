-- Token da conta Meta do dono (Embedded Signup/coexistência):
-- cada empresa conectada guarda o token da própria conta.
alter table whatsapp_conexoes add column if not exists meta_access_token text;
