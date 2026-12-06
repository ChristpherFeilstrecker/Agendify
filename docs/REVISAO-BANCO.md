# Revisão do banco — tabelas e colunas

**Projeto:** site de agendamento para salões de beleza  
**Script:** `01-banco-supabase.sql` · **Total:** 11 tabelas (9 principais + 2 de ligação)  
**Status:** rascunho para revisão antes de rodar no Supabase

Padrões em quase todas as tabelas:
- `id` — identificador único (UUID) da linha
- `empresa_id` — de qual empresa/salão aquela linha é (separa os dados entre salões)
- `criado_em` — quando a linha foi criada

---

## 1. empresas
**Finalidade:** uma linha por salão/empresa. É a base do multi-tenant: tudo o resto aponta para uma empresa.

| Coluna | Finalidade |
|---|---|
| `id` | Identificador da empresa |
| `slug` | Nome na URL, ex. `salao-da-maria` em `/salao-da-maria`. Único |
| `nome_exibicao` | Nome como aparece no login do cliente |
| `imagem_url` | Logo/imagem da empresa enviada no admin |
| `cor_primaria` / `cor_secundaria` | Cores do site daquela empresa |
| `plano` | `basico`, `intermediario` ou `completo` |
| `pix_qr_code_url` | Imagem do QR Code Pix cadastrada no admin |
| `pix_copia_cola` | Código Pix copia e cola |
| `criado_em` | Data de cadastro da empresa |

## 2. usuarios_admin
**Finalidade:** quem acessa o `/admin/<empresa>` com usuário e senha.

| Coluna | Finalidade |
|---|---|
| `id` | Identificador do usuário |
| `empresa_id` | Empresa daquele usuário |
| `nome_usuario` | Login do admin |
| `email` | Para o “esqueci minha senha” |
| `senha_hash` | Senha guardada só como hash, nunca em texto |
| `papel` | `master` (1 por empresa) ou `profissional` |
| `pode_ver_outros_profissionais` | Se o profissional pode trocar de profissional na Agenda/Financeiro |
| `pode_ver_financeiro` | Se o profissional pode ver o Financeiro |
| `criado_em` | Data de criação do usuário |

## 3. profissionais
**Finalidade:** funcionários/profissionais que atendem no salão.

| Coluna | Finalidade |
|---|---|
| `id` | Identificador do profissional |
| `empresa_id` | Empresa dele |
| `nome` | Nome mostrado para o cliente |
| `foto_url` | Foto opcional na escolha do profissional |
| `especialidade` | Ex. coloração, manicure e pedicure |
| `ativo` | Se está ativo para agendamento |
| `criado_em` | Data de cadastro |

## 4. servicos
**Finalidade:** serviços oferecidos, com preço e duração cadastrados no admin.

| Coluna | Finalidade |
|---|---|
| `id` | Identificador do serviço |
| `empresa_id` | Empresa dele |
| `nome` | Nome do serviço |
| `descricao` | Descrição opcional |
| `foto_url` | Foto opcional do serviço |
| `preco` | Preço do serviço |
| `duracao_minutos` | Duração que será bloqueada na agenda |
| `ativo` | Se está disponível para agendamento |
| `criado_em` | Data de cadastro |

## 5. profissional_servicos
**Finalidade:** tabela de ligação — quais serviços cada profissional faz. Um profissional faz vários serviços e um serviço pode ser feito por vários profissionais.

| Coluna | Finalidade |
|---|---|
| `profissional_id` | Profissional |
| `servico_id` | Serviço que ele faz |

## 6. produtos
**Finalidade:** produtos usados nos serviços, para calcular custo e lucro no financeiro.

| Coluna | Finalidade |
|---|---|
| `id` | Identificador do produto |
| `empresa_id` | Empresa dele |
| `nome` | Nome do produto |
| `custo` | Custo do produto |
| `criado_em` | Data de cadastro |

## 7. servico_produtos
**Finalidade:** tabela de ligação — quais produtos e em que quantidade cada serviço usa.

| Coluna | Finalidade |
|---|---|
| `servico_id` | Serviço |
| `produto_id` | Produto usado |
| `quantidade` | Quanto daquele produto o serviço usa |

## 8. clientes
**Finalidade:** cliente final que agenda pelo site. Login só com nome + telefone, sem senha.

| Coluna | Finalidade |
|---|---|
| `id` | Identificador do cliente, reutilizado nos agendamentos |
| `empresa_id` | Empresa/salão dele |
| `nome` | Nome da primeira vez que entrou |
| `telefone` | Só dígitos, ex. `11999999999`. É a chave: único por empresa |
| `criado_em` | Data do primeiro acesso |

## 9. horarios_trabalho
**Finalidade:** horários de trabalho de cada profissional, base para mostrar horários livres.

| Coluna | Finalidade |
|---|---|
| `id` | Identificador do horário |
| `profissional_id` | Profissional |
| `dia_semana` | 0 = domingo até 6 = sábado |
| `hora_inicio` | Início do expediente/turno |
| `hora_fim` | Fim do expediente/turno |

## 10. agendamentos
**Finalidade:** o coração do sistema — cada horário marcado.

| Coluna | Finalidade |
|---|---|
| `id` | Identificador do agendamento |
| `empresa_id` | Empresa |
| `cliente_id` | Cliente que agendou |
| `profissional_id` | Profissional escolhido |
| `servico_id` | Serviço escolhido |
| `data_hora_inicio` | Início do atendimento |
| `data_hora_fim` | Fim = início + duração do serviço |
| `status` | `agendado`, `concluido`, `cancelado` ou `faltou` |
| `preco_cobrado` | Preço do serviço na hora do agendamento |
| `comissao_valor` | Taxa/comissão do salão quando o profissional é terceirizado |
| `criado_em` | Quando foi agendado |

Trava no banco: dois agendamentos `agendado` do mesmo profissional não podem se sobrepor no horário.

## 11. historico_chat
**Finalidade:** histórico do chat da aba de Suporte no admin.

| Coluna | Finalidade |
|---|---|
| `id` | Identificador da mensagem |
| `empresa_id` | Empresa que pediu suporte |
| `usuario_admin_id` | Usuário do admin que mandou |
| `mensagem` | Texto da dúvida/problema |
| `resposta` | Resposta do suporte |
| `criado_em` | Data da mensagem |

---

## Pontos para decidir nesta revisão

1. **Ligar `profissionais` ao `usuarios_admin`:** hoje são tabelas separadas, sem ligação. Para um usuário profissional ver só a agenda dele, a API precisa saber qual profissional é aquele usuário. Sugestão: adicionar `usuario_admin_id` em `profissionais` (opcional, um profissional pode não ter login).
2. **WhatsApp da empresa:** `empresas` não tem telefone/WhatsApp de contato. Pode ser útil para confirmações e para o cliente falar com o salão.
3. **Observação no agendamento:** `agendamentos` não tem campo de observação do cliente (ex. “quero só as pontas”). Pode entrar agora se fizer sentido.
