# Site de agendamento para salões de beleza — Especificação

**Data:** 2026-12-05 · **Status:** especificação fechada pelo Christopher na conversa; nada construído ainda.
**Objetivo:** um único site, multi-empresa, para agendamento de serviços de beleza (cabeleireiro, salão, manicure, pedicure). O cliente agenda pelo link enviado no WhatsApp; a empresa gerencia tudo no admin; o Christopher gerencia as empresas no painel master.

## 1. Visão geral

- Um site e um banco de dados para várias empresas. Todos os dados (profissionais, serviços, clientes, agendamentos, financeiro) são separados por empresa — um salão não vê os dados do outro.
- Ordem de construção combinada: **1) banco de dados → 2) API/backend → 3) frontend**.
- Fluxo de trabalho combinado: via **GitHub** (o Dovakin não tem acesso direto ao VS Code do PC do Christopher; alternativa oferecida: enviar o projeto em zip). Repositório único, com uma pasta para a API e outra para o front. O site fica rodando com link de prévia no navegador, e o Dovakin manda prints a cada evolução.

## 2. Lado do cliente (agendamento)

1. Cliente chama a empresa no **WhatsApp**. A resposta automática diz que o agendamento é pelo site e envia o link.
2. Link no formato `www.site.com/<nome-da-empresa>`. A API consulta a empresa e mostra **nome e imagem** dela no login.
3. **Login = nome + telefone apenas.** Sem página de cadastro separada, sem senha, sem "esqueci minha senha" nem "cadastre-se".
   - Telefone com **formato/máscara padronizado** (ex.: `(11) 99999-9999`), igual para todos.
   - Na primeira vez, o login **cria** o cadastro do cliente com o nome digitado.
   - Nas vezes seguintes, o sistema busca **pelo telefone**: se já existir cadastro, reutiliza o **ID daquele cliente** para o agendamento — mesmo que o nome digitado esteja errado; o nome digitado depois é ignorado.
4. Depois do login, o cliente **escolhe o profissional**; na **mesma página** aparecem os **serviços que aquele profissional faz**; ele escolhe o serviço.
5. Vai para o **calendário**, escolhe dia e horário livre. O agendamento **bloqueia exatamente a duração do serviço** (ex.: 30 min ou 2h), conforme cadastrado no admin.
6. Rotas:
   - `/<empresa>` — login (API traz nome, imagem e cores da empresa)
   - `/servicos/<empresa>` — profissionais e serviços daquela empresa
   - `/agendamento/<empresa>` — horários livres do profissional escolhido e confirmação do agendamento

## 3. Lado da empresa (admin)

- Link `www.site.com/admin/<empresa>`. A empresa recebe **dois links**: o do cliente e o do admin.
- Acesso com **usuário + senha**, mesmo com o link — adivinhar o nome da empresa não basta para entrar.
- Cadastro do usuário da empresa inclui **e-mail**, para recuperação de senha por conta própria: "esqueci minha senha" envia um link de nova senha para o e-mail, sem depender do Christopher.
- O admin cadastra: **profissionais/funcionários, horários de trabalho, serviços (preço e duração)**.
- **Financeiro:** soma os serviços agendados por dia / semana / mês; mostra serviços feitos, quanto entrou, quanto gastou de produto e **lucro**.
- **Produtos:** ao cadastrar um serviço, a empresa registra os produtos usados e o custo deles; o custo entra no cálculo do financeiro.
- **Comissão (opcional, por empresa):** para profissional terceirizado, o salão cobra uma taxa/comissão por serviço feito no salão; entra no cálculo.
- **Personalização / Perfil da empresa:** a empresa define o nome como aparece no login, faz upload da imagem/logo e escolhe as cores do site dela. Quando o cliente abre `/<empresa>`, a API traz nome, imagem e cores, e as páginas abrem com a cara daquela empresa.
- **Suporte 24h:** aba de Suporte dentro do admin. A empresa manda a mensagem, um assistente de IA responde na hora; se não resolver, ele envia mensagem para o **WhatsApp do Christopher** com o resumo do problema e qual empresa é, para ele assumir.

## 4. Usuários do admin (3 níveis)

| Nível | Quem cria | O que vê / pode fazer |
|---|---|---|
| **Christopher (master geral)** | — | Área própria, ex.: `/master` ou `/controle-geral`, com usuário + senha. Vê as empresas cadastradas e o plano de cada uma; cadastra o usuário master de cada empresa. |
| **Master da empresa (fixo)** | Christopher | Controle total: cadastra funcionários, serviços, horários, preços, produtos e financeiro. Pode trocar a própria senha, mas **não pode criar outro master** — só usuários profissionais. Sempre vê **todos os profissionais** na Agenda e no Financeiro, com seletor para trocar de profissional. Define as permissões de cada profissional. |
| **Profissional** | Master da empresa (cria nome + senha) | Por padrão, só vê a aba **Agenda**, com os agendamentos dele. Dependendo do plano, também vê o Financeiro. Se o master liberar a permissão "ver outros profissionais", ele pode trocar de profissional na Agenda e no Financeiro; sem ela, vê só os dados dele, sem seletor. |

## 5. Planos (preços definidos pelo Christopher)

| Plano | Preço/mês | O que inclui |
|---|---|---|
| **Básico** | ~R$ 19,90–20 | Só agendamento. Após agendar, o cliente recebe confirmação no WhatsApp da própria empresa. |
| **Intermediário** | ~R$ 29,90–30 | Tudo do Básico + lembrete no WhatsApp **1 dia antes** e **na manhã do dia** do serviço + opções extras no admin (a definir). |
| **Completo** | ~R$ 49 | Tudo do Intermediário + financeiro completo, cadastro de produtos/custos por serviço e cadastros completos. |

**Em aberto (2026-12-05, atualizado na memória):** se manter 3 planos ou só 2 (Básico + Intermediário), e se o financeiro fica só no Completo ou passa para o Intermediário. Nada decidido ainda — isso muda o que cada plano libera no admin. Contexto: o público-alvo são pequenos salões, sensíveis a preço; concorrentes já oferecem bastante em planos de ~R$20, então um plano complexo/caro dificilmente venderia para eles. O Christopher ainda está pensando na estrutura de planos e voltará com a decisão — não pressionar.

## 6. Decisões em aberto (travam o início da construção)

1. **Nome do site / do repositório** — o Christopher ainda não informou. O Dovakin cria o repositório depois que o GitHub for conectado, com o nome que ele disser.
2. **Conectar o GitHub** — ainda não conectado (verificado em 2026-12-05). É o primeiro passo: sem isso, nada pode ser criado no repositório.
3. **Opções extras do plano Intermediário no admin** — o Christopher disse que ainda vai definir.
3b. **2 ou 3 planos?** — em aberto se o financeiro fica só no Completo ou passa para o Intermediário, e se o modelo final tem 3 planos ou só 2 (Básico + Intermediário).
4. **Como enviar as mensagens de WhatsApp** (confirmação, lembretes e escalonamento do suporte) — mecanismo não definido: ex. WhatsApp Business API, Evolution API ou outro. Afeta custo e hospedagem.
5. **Tecnologias e hospedagem** — banco, linguagem da API e onde API + banco vão rodar (precisam de servidor). Não decidido ainda.
6. **Nome da aba de personalização** — "Personalização" ou "Perfil da empresa" (em aberto).

## 7. Ideias sugeridas pelo Dovakin, ainda não confirmadas pelo Christopher

- Cliente ver, cancelar ou remarcar o próprio agendamento.
- Profissional bloquear um horário ou dia de folga.
- Status do agendamento (agendado, concluído, cancelado, faltou), para o financeiro contar só o que foi concluído.
- Confirmação na tela depois de agendar, para o cliente não ficar na dúvida.
- **Notificação pré-atendimento (ideia proposta, não confirmada):** aviso em pop-up/push dentro do plano para o profissional antes de um serviço — ex. 15/10 min antes, "próximo atendimento é X com o cliente Y" — configurável (ligar/desligar), fixo ou com fechamento automático após 5–10 segundos, para os planos Intermediário/Completo.

## 8. O que foi descartado

- Usar um projeto pronto de agendamento como base: o Christopher achou os exemplos mostrados (Openfront Salon, Haar, SoloSalon, Sistema Salão de Beleza em PHP/MySQL) **muito complexos** e prefere um fluxo próprio, mais simples.

## 9. Próximos passos

1. Christopher conecta o GitHub e informa o nome do site/repositório.
2. Dovakin cria o repositório e começa pela **parte 1: banco de dados**, depois API e front, mandando link de prévia e prints a cada evolução.
3. Decidir os itens 3–5 da seção 6 antes (ou durante) a construção da API, pois afetam o desenho do banco.

## 10. Decisões de 2026-12-05 (WhatsApp, custos e pagamento da assinatura)

- **Envios pelo WhatsApp de cada empresa:** o número fica em `empresas.whatsapp_telefone`; a conexão, em `whatsapp_conexoes`; a fila/log, em `whatsapp_mensagens`. Caminho: API oficial da Meta (Cloud API).
- **Básico:** só a mensagem de confirmação após o agendamento. **Intermediário e Completo:** também lembrete 1 dia antes e na manhã do dia — cada lembrete é **opcional**, com toggle ligar/desligar no admin (`lembrete_1_dia_ativo`, `lembrete_manha_ativo`).
- **Aba WhatsApp no admin** explica os gastos e tem o contador do mês: 1.000 mensagens de serviço grátis/mês por número dentro da janela de 24h; lembrete fora da janela é template de utilidade a R$ 0,04 por mensagem entregue. O contador mostra enviadas, grátis estimadas, pagas estimadas e custo estimado, e avisa quando a franquia grátis acaba.
- **Aba Pagamento no admin:** mostra o valor do mês do plano, o QR Pix e o copia e cola do Christopher, e permite enviar o comprovante. Ao enviar, fica "aguardando confirmação". O Christopher confere no master se o dinheiro entrou e confirma; a empresa vê um pop-up "Pagamento confirmado" (texto final pode mudar). Se recusar, informa o motivo e a empresa é avisada.
- **Dados do Christopher:** ficam em `plataforma_config` (nome recebedor, e-mail, WhatsApp, QR Pix, copia e cola) e o login dele em `plataforma_admins`. Ele **não** é cadastrado como empresa.
- **Painel master (`/master`):** empresas com plano e pagamento do mês, pagamentos aguardando confirmação com acesso ao comprovante, confirmar/recusar, e a configuração dos dados de recebimento.
- **Botões de confirmação no WhatsApp (2026-12-05):** a confirmação leva [Confirmar presença] e [Não fui eu]; os lembretes, [Confirmar presença] e [Preciso cancelar]. Se o cliente digitou o telefone errado e um terceiro recebe a mensagem, "Não fui eu" cancela o agendamento (motivo `telefone_incorreto`), libera o horário, cancela lembretes pendentes e avisa o salão. Confirmar marca `presenca_confirmada` e a Agenda mostra o selo "Presença confirmada". O clique chega pelo webhook com payload `"<acao>:<agendamento_id>"` e é validado contra o telefone do cliente; cliques repetidos são ignorados.
- **Fechamento e repasse do WhatsApp (2026-12-05):** o Christopher paga a Meta centralizado e controla tudo; cada empresa reembolsa o uso junto com a mensalidade do mês seguinte. O site verifica o custo real pelos status de entrega do webhook da Meta (só mensagem entregue conta; serviço: 1.000 grátis/mês por número, depois R$ 0,04; utilidade: R$ 0,04; `billable=false` não custa). A mensalidade vira plano + WhatsApp do mês anterior, com breakdown na aba Pagamento ("O WhatsApp é pago pelo Agendify à Meta e repassado aqui, a R$ 0,04 por mensagem paga (tarifa da Meta arredondada)"), o custo entra no Financeiro da empresa (descontado do lucro) e o master vê o relatório mensal: custo Meta total, total a receber por empresa e margem das mensalidades.
