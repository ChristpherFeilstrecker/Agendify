# Banco de dados (Supabase)

`01-banco-supabase.sql` cria as 13 tabelas do Agendify (11 principais + 2 de ligação: `profissional_servicos` e `servico_produtos`). A tabela do suporte chama-se `historico_chat`.

O script 01 **já foi rodado com sucesso** no projeto Supabase do Christopher em 2026-12-05 (“Success. No rows returned”, com “Run without RLS”), na versão com 11 tabelas.

`02-whatsapp.sql` é a atualização do WhatsApp: adiciona `empresas.whatsapp_telefone` (o número de cada empresa, pelo qual os envios saem) e as tabelas `whatsapp_conexoes` e `whatsapp_mensagens`. Rode esse arquivo no SQL Editor do projeto que já existe. O script 01 atual já inclui tudo para instalações novas.

Para um projeto novo: Supabase → SQL Editor → New query → cole o `01-banco-supabase.sql` → Run. Não envie a senha do banco nem chaves para ninguém; a API usa `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` apenas no servidor (ver `api/.env.example`).

RLS está desligado por enquanto e deve ser ativado com políticas antes de produção pública.
