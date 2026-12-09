-- Limpeza: profissionais duplicados criados durante um teste no Salão Teste
-- (duas "Maria Silva" sem especialidade e um login maria.silva).
delete from usuarios_admin
where nome_usuario = 'maria.silva'
  and empresa_id = (select id from empresas where slug = 'salao-teste');

delete from profissionais
where nome = 'Maria Silva'
  and especialidade is null
  and empresa_id = (select id from empresas where slug = 'salao-teste');
