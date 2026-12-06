# Banco de dados (Supabase)

`01-banco-supabase.sql` cria as 11 tabelas do Agendify (9 principais + 2 de ligação: `profissional_servicos` e `servico_produtos`). A tabela do suporte chama-se `historico_chat`.

Este script **já foi rodado com sucesso** no projeto Supabase do Christopher em 2026-12-05 (“Success. No rows returned”, com “Run without RLS”).

Para um projeto novo: Supabase → SQL Editor → New query → cole o arquivo → Run. Não envie a senha do banco nem chaves para ninguém; a API usa `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` apenas no servidor (ver `api/.env.example`).

RLS está desligado por enquanto e deve ser ativado com políticas antes de produção pública.
