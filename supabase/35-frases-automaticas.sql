-- ------------------------------------------------------------
-- 35. Frase editável do salão nas mensagens automáticas
--     (aniversário e retorno): o salão pode oferecer brinde,
--     desconto ou procedimento grátis dentro do modelo aprovado
--     pela Meta. Decisão do Christopher em 2026-12-08.
-- ------------------------------------------------------------

alter table empresas
  add column if not exists aniversario_frase text,
  add column if not exists retorno_frase text;
