-- 52-demo-studio-bella.sql
-- Studio Bella vira a demonstração pública de salões (substitui o Salão Teste).
-- Rode no SQL Editor do Supabase.

-- 0) Apaga o Salão Teste PRIMEIRO: ele ocupa o número da plataforma e a
--    coluna whatsapp_telefone é única (erro 23505 se tentar ligar o Studio
--    Bella antes de apagar).
delete from public.empresas where slug = 'salao-teste';

-- 1) Studio Bella vira demo (trava senha/Pix/usuários no admin, banner verde,
--    WhatsApp silencioso: só confirmação de agendamento pelo número da plataforma).
update public.empresas
set demo = true,
    whatsapp_telefone = '5551989477910'
where slug = 'studio-bella';

-- 2) Liga o Studio Bella ao número da plataforma (confirmações saem por ele).
insert into public.whatsapp_conexoes (empresa_id, provedor, meta_phone_number_id, status, conectado_em, atualizado_em)
select id, 'meta_cloud', '1481971938332455', 'conectado', now(), now()
from public.empresas where slug = 'studio-bella'
on conflict (empresa_id) do update
  set meta_phone_number_id = excluded.meta_phone_number_id,
      status = 'conectado',
      atualizado_em = now();

-- 3) Chave Pix de teste do Studio Bella (mesma chave do Christopher; demo não recebe de verdade).
update public.empresas
set pix_chave = '+5551989477910',
    pix_nome_recebedor = 'CHRISTOPHER FEILSTRECKER',
    pix_cidade = 'ROLANTE'
where slug = 'studio-bella';

-- 4) Texto de acesso da demonstração pública que a Lia envia (senha pública das demos).
update public.plataforma_config
set demo_acesso_texto = 'pw.tec.br/admin/studio-bella — usuário: admin · senha: admin123 (o mesmo acesso vale para pw.tec.br/admin/academia-teste)'
where id = 1;

-- 5) (O Salão Teste já foi apagado no passo 0.)

notify pgrst, 'reload schema';
