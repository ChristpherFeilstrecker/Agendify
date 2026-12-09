import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';

type Tutorial = { chave: string; titulo: string; descricao: string; video_url: string | null; ordem: number };

/** Guias escritos de cada aba (complementam os vídeos). */
const GUIAS: Record<string, { intro: string; secoes: { titulo: string; texto: string; imagem?: string; legenda?: string }[]; dica?: string }> = {
  comecando: {
    intro: 'Bem-vindo ao PlinWeb! Você tem dois links: o de agendamento (para suas clientes) e o do painel (para você). O painel é onde você cadastra tudo; a cliente só usa o link de agendamento.',
    secoes: [
      { titulo: 'Cadastre sua equipe e seus serviços', texto: 'No painel, cadastre quem atende em Equipe (nome, foto, especialidade e horários de trabalho) e o que o salão oferece em Serviços, com preço e duração para cada profissional.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692082952-37d96bef.jpg', legenda: 'A aba Equipe, onde você cadastra as profissionais e os horários delas.' },
      { titulo: 'Deixe o salão com a sua cara', texto: 'Em Perfil, coloque o nome do salão, a logo, as cores e o WhatsApp da empresa. É isso que a cliente vê ao abrir seu link.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692485471-9b32d737.jpg', legenda: 'O Perfil da empresa: nome, logo e cores do salão.' },
      { titulo: 'Compartilhe seu link de agendamento', texto: 'Seu link é pw.tec.br/seu-salao. Coloque no Instagram, no WhatsApp e onde mais quiser. A cliente entra só com nome e telefone — sem baixar aplicativo e sem criar senha.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692430063-cfca1ebb.jpg', legenda: 'A tela que a cliente vê ao abrir seu link: só nome e telefone.' },
      { titulo: 'A cliente agenda sozinha', texto: 'Ela escolhe a profissional, o serviço e o horário livre. Ao confirmar, recebe a confirmação no WhatsApp e o horário aparece na sua Agenda.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692431691-981538ae.jpg', legenda: 'A cliente escolhe profissional e serviço, com preço e duração.' },
    ],
    dica: 'Você tem 2 meses grátis para testar tudo com calma. Nesse período, só o uso de WhatsApp acima de R$ 5,00 no mês é cobrado.',
  },
  agenda: {
    intro: 'A Agenda mostra todos os agendamentos do dia, com serviço, cliente, telefone e valor. É aqui que você acompanha o movimento do salão.',
    secoes: [
      { titulo: 'Veja o dia todo de uma vez', texto: 'Use o campo Dia para ver qualquer data. Se tiver mais de uma profissional, filtre pelo nome dela para ver só os horários dela.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692477187-1764f041.jpg', legenda: 'A Agenda do dia, com todos os agendamentos e os botões de ação.' },
      { titulo: 'Conclua o atendimento', texto: 'Quando o atendimento terminar, toque em Concluir. Só serviços concluídos entram no Financeiro — é assim que o lucro fica certo.' },
      { titulo: 'Marque o pagamento', texto: 'Se a cliente pagou por Pix, toque em Marcar pago quando o dinheiro cair na sua conta. Ela vê o "✓ Pago" no agendamento dela.' },
      { titulo: 'Cancele quando precisar', texto: 'Toque em Cancelar e o horário volta a ficar livre para outra cliente. "✓ Presença confirmada" significa que a cliente confirmou pelo WhatsApp. Se aparecer "telefone incorreto", aquela pessoa avisou que não fez o agendamento e o horário já foi liberado.' },
      { titulo: 'Agende manualmente', texto: 'Cliente marcou pelo telefone ou no balcão? Toque em ＋ Novo agendamento: nome, WhatsApp, profissional, serviço, dia e horário livre. O telefone é a chave: se a cliente já existe, o cadastro dela é reaproveitado. Você pode enviar a confirmação no WhatsApp na hora e já cadastrar o aniversário dela.' },
      { titulo: 'Retorno: repita o ano inteiro', texto: 'No agendamento manual, a opção Retorno agenda a série toda de uma vez: toda semana, a cada 15 dias ou todo mês (no mesmo dia da semana e na mesma semana do mês). Dias ocupados ou de folga são pulados e avisados. Para desfazer, use Cancelar retorno: cancela aquele horário e todos os próximos da série.' },
      { titulo: 'Ficha da cliente', texto: 'Toque em Ficha em qualquer agendamento para guardar observações (alergia, preferência, recado) e o aniversário da cliente. As observações aparecem na própria linha da agenda, para a profissional ver sem abrir nada.' },
      { titulo: 'Sub-abas da Agenda', texto: 'Agenda mostra o dia; Cancelados reúne os cancelamentos do dia; Clientes lista as aniversariantes do mês e quem sumiu há mais de 45 dias, com botão para chamar no WhatsApp. No plano Completo aparece também a Lista de espera: quando um horário cancela, a vaga é oferecida pelo WhatsApp para a primeira da fila que encaixar.' },
      { titulo: 'Comanda digital (Intermediário e Completo)', texto: 'No atendimento, toque em Comanda: o serviço já entra com o preço. Adicione produtos vendidos (shampoo, por exemplo) ou itens avulsos, dê desconto se quiser, escolha a forma de pagamento e toque em Fechar comanda. O atendimento é concluído e marcado como pago na hora, e o valor entra no caixa do dia, na aba Financeiro.' },
      { titulo: 'Ficha com fotos (antes/depois)', texto: 'Na Ficha da cliente você pode adicionar fotos do antes e depois (cílios, estética, coloração). Toque em Adicionar foto, escolha a imagem e ela fica guardada na ficha para consultar no próximo atendimento.' },
      { titulo: 'Mensalidades das clientes (Intermediário e Completo)', texto: 'Em Serviços, sub-aba Mensalidades, crie o plano mensal (ex.: Pilates 2x por semana, R$ 180, vence dia 10) e assine a cliente pela Ficha dela, na Agenda. O sistema gera a cobrança e avisa no WhatsApp 3 dias antes do vencimento; quando o Pix cair, marque pago na lista de cobranças.' },
      { titulo: 'Vale-presente (plano Completo)', texto: 'Em Serviços, sub-aba Vale-presente, crie o vale com o valor e passe o código para quem comprou. Na hora de pagar, feche a comanda com a forma Vale-presente e informe o código: o saldo que sobrar continua valendo.' },
      { titulo: 'Use o pacote da cliente', texto: 'Se a cliente comprou um pacote daquele serviço (planos Intermediário e Completo), o agendamento mostra o botão Usar pacote com o saldo. Um toque abate a sessão e marca como pago. Cancelou? A sessão volta para o saldo automaticamente.' },
    ],
    dica: 'Profissional com login próprio vê só a própria agenda (a menos que você libere ver as outras em Equipe).',
  },
  equipe: {
    intro: 'Em Equipe você cadastra as profissionais do salão, os horários de cada uma e quem pode entrar no sistema.',
    secoes: [
      { titulo: 'Cadastre a profissional', texto: 'Em Cadastrar profissional, preencha nome, especialidade, uma descrição curta e a foto. A foto e a descrição aparecem no site do salão, então capriche.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692479328-791cf004.jpg', legenda: 'O formulário de cadastro da profissional: nome, especialidade, descrição e foto.' },
      { titulo: 'Cadastre os horários de trabalho', texto: 'Selecione a profissional e cadastre os horários dela (dia da semana, início e fim). Só os horários dentro dessa grade ficam disponíveis para a cliente agendar.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692082952-37d96bef.jpg', legenda: 'A grade de horários da profissional e o card de acesso ao sistema.' },
      { titulo: 'Crie o login dela', texto: 'No card Acesso ao sistema, toque em Criar login de acesso: defina o usuário e a senha inicial e marque as abas que ela pode ver. Pagamento e Equipe nunca aparecem para profissionais; Serviços, WhatsApp e Site são só leitura.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692488649-cd248144.jpg', legenda: 'Ao criar o login, você marca exatamente quais abas ela pode ver.' },
      { titulo: 'Controle o que ela enxerga', texto: '"Pode ver outros profissionais" libera a agenda e o financeiro de todas; sem isso, ela só enxerga os próprios números. Esqueceu a senha? Use Trocar senha. Saiu da empresa? Use Excluir login.' },
    ],
    dica: 'Nos planos Básico e Intermediário é 1 profissional; no Completo, quantas precisar.',
  },
  servicos: {
    intro: 'Em Serviços você cadastra o que o salão oferece. Cada serviço pode ter preço e duração diferentes para cada profissional.',
    secoes: [
      { titulo: 'Cadastre o serviço', texto: 'Em Cadastrar serviço, escreva o nome e uma descrição curta — ela aparece para a cliente na hora de agendar.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692480712-e28502cf.jpg', legenda: 'O formulário do serviço: nome, descrição, profissionais e produto.' },
      { titulo: 'Preço e duração por profissional', texto: 'Selecione quem faz esse serviço e informe o preço e a duração de cada profissional. O tempo bloqueado na agenda é exatamente essa duração: serviço de 45 minutos bloqueia 45 minutos.' },
      { titulo: 'Desconte o custo do produto', texto: 'Se o serviço gasta produto (tintura, por exemplo), marque Adicionar produto e informe o valor. Esse custo é descontado no Financeiro, para você saber o lucro real de cada serviço.' },
      { titulo: 'Turmas: várias clientes no mesmo horário', texto: 'No cadastro do serviço, o campo Vagas por horário define a turma: 1 é atendimento individual; 6, por exemplo, permite 6 clientes no mesmo horário daquele serviço (pilates, yoga, funcional). A cliente vê quantas vagas restam ao agendar, e na Agenda cada atendimento da turma mostra o selo Turma com a ocupação. Quando as vagas acabam, o horário some para novas clientes.' },
      { titulo: 'Pacotes de sessões (Intermediário e Completo)', texto: 'Na sub-aba Pacotes, crie pacotes como "Massagem 10x": escolha o serviço, o número de sessões, o preço do pacote e, se quiser, uma validade em dias. Para vender, abra a Ficha da cliente na Agenda e toque em Vender. O saldo fica na ficha, cada atendimento abate uma sessão pelo botão Usar pacote e a receita entra no Financeiro no dia da venda.' },
      { titulo: 'Estoque de produtos (plano Completo)', texto: 'Na sub-aba Estoque, informe a quantidade de cada produto e o mínimo que você quer manter. Ao concluir um atendimento, o sistema abate sozinho a quantidade usada no serviço; quando chega no mínimo, aparece o aviso Estoque baixo. Produto sem quantidade cadastrada não é controlado.' },
      { titulo: 'Confira a lista', texto: 'Na Consulta você vê todos os serviços com preço e duração, e pode Editar ou Excluir quando precisar. Serviço sem profissional vinculado some das opções da cliente.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692084879-6f3cf4e4.jpg', legenda: 'A lista de serviços do salão, com preço e duração por profissional.' },
    ],
    dica: 'Preço por profissional é ótimo quando uma profissional experiente cobra mais pelo mesmo serviço.',
  },
  financeiro: {
    intro: 'O Financeiro soma só os serviços concluídos e mostra quanto entrou, quanto custou e quanto sobrou. Disponível no plano Completo.',
    secoes: [
      { titulo: 'Escolha o período', texto: 'Informe De e Até e toque em Consultar. O resultado aparece na hora, com o detalhamento dia a dia.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692086327-ea6c9629.jpg', legenda: 'O Financeiro do período: receita, custos, comissão, WhatsApp e lucro.' },
      { titulo: 'Entenda os números', texto: 'Receita é a soma dos serviços concluídos. Custo de produtos vem dos produtos cadastrados em cada serviço. Comissão é o valor combinado com profissionais terceirizadas. WhatsApp (Meta) é o custo das mensagens entregues no período, já descontado do lucro.' },
      { titulo: 'Cada uma vê só os próprios números', texto: 'Profissional com acesso ao Financeiro enxerga somente os próprios atendimentos e valores. Os números do salão inteiro são só seus.' },
      { titulo: 'Pacotes e sinais entram na conta', texto: 'A venda de um pacote entra na receita do dia da venda (o uso da sessão não cobra de novo). O cartão Sinais via Pix mostra os sinais recebidos, os retidos por cancelamento tardio e permite sacar para a sua conta quando quiser.' },
    ],
    dica: 'Para o lucro ficar certo, lembre de concluir os atendimentos na Agenda e cadastrar os produtos dos serviços.',
  },
  whatsapp: {
    intro: 'As mensagens saem pelo WhatsApp da sua empresa: a confirmação logo após o agendamento e, nos planos Intermediário e Completo, os lembretes.',
    secoes: [
      { titulo: 'Seu número envia as mensagens', texto: 'Cadastre o número do salão em Perfil (WhatsApp da empresa). A confirmação é enviada assim que a cliente agenda, e ela pode tocar em "Confirmar presença" na própria conversa.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692088185-9992bcb3.jpg', legenda: 'A aba WhatsApp: custos explicados, lembretes e o contador do mês.' },
      { titulo: 'Ligue os lembretes', texto: 'Lembrete 1 dia antes e Lembrete na manhã do dia: ligue ou desligue quando quiser. Eles ajudam a reduzir as faltas, porque a cliente pode confirmar ou cancelar com um toque.' },
      { titulo: 'Custos, sem complicação', texto: 'Mensagem da cliente é grátis. Sua resposta automática logo em seguida é grátis até 1.000 por mês. Só o lembrete em outro dia custa 4 centavos por mensagem entregue. O contador do mês mostra quantas mensagens já foram e quanto resta da franquia grátis.' },
      { titulo: 'Mensagens que trazem a cliente de volta (Intermediário e Completo)', texto: 'Na seção Mensagens que trazem a cliente de volta, ligue o que quiser: aniversário da cliente (sai às 9h do dia, com a sua frase de brinde ou desconto), retorno de quem sumiu (você escolhe depois de quantos dias sem atender) e pedido de avaliação no Google algumas horas depois do atendimento concluído. Cada mensagem custa 4 centavos e nenhuma cliente recebe a mesma mensagem duas vezes seguidas.' },
      { titulo: 'Link "Como chegar"', texto: 'Cadastre o endereço do negócio no Perfil e a confirmação e os lembretes passam a levar o link do mapa. Cliente nova não se perde e não atrasa procurando o salão.' },
    ],
    dica: 'Responder manualmente pelo aplicativo WhatsApp Business nunca custa nada.',
  },
  site: {
    intro: 'O Site é a página completa do seu salão (pw.tec.br/seu-salao/site), com fotos, serviços, preços e botão de agendar. É um adicional de R$ 9,90/mês em qualquer plano.',
    secoes: [
      { titulo: 'Escolha o modelo', texto: 'Elegante, Minimalista ou Preto moderno. Tocou, salvou — pode trocar quando quiser. Depois preencha a frase da capa, o Sobre nós e as fotos: fachada, capa e até 8 fotos do seu trabalho.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692090032-a2801f8d.jpg', legenda: 'A aba Site: escolha do modelo e os textos da página do salão.' },
      { titulo: 'Promoções que vendem', texto: 'Escolha serviços com preço especial: o site mostra o preço normal riscado e o promocional, e a cliente agenda direto pelo botão pagando o preço da promoção.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692482157-259baba2.jpg', legenda: 'As promoções do site, com preço especial e agendamento direto.' },
      { titulo: 'Combos, Instagram e depoimentos', texto: 'Monte combos com preço fechado, suba as fotos dos seus melhores trabalhos como Destaques do Instagram e cadastre depoimentos de clientes. Serviços, equipe e horários entram automaticamente do seu cadastro.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692483868-ba625c14.jpg', legenda: 'Os depoimentos de clientes que aparecem no site.' },
      { titulo: 'Seu próprio domínio', texto: 'Quer um endereço só seu (ex.: seusalao.com.br)? Fale com o suporte: a gente registra e configura por R$ 40/ano. Se você já tem o domínio, apontar para o site é grátis.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692433163-b4d2a685.jpg', legenda: 'O site do salão como a cliente vê, com botão de agendar.' },
    ],
    dica: 'Coloque o link do site na bio do Instagram: a cliente vê seu trabalho e já agenda dali.',
  },
  pagamento: {
    intro: 'Aqui você paga a mensalidade do PlinWeb e acompanha o histórico. A mensalidade vence todo dia 10.',
    secoes: [
      { titulo: 'Pague pelo Pix', texto: 'O valor do mês aparece com o QR Code Pix e o código copia e cola, já com o valor exato (plano + site, se tiver + WhatsApp do mês anterior). Pague pelo app do seu banco e envie o comprovante aqui na aba.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692091708-824ef98f.jpg', legenda: 'A aba Pagamento: situação do teste e o histórico de mensalidades.' },
      { titulo: 'Tolerância e bloqueio', texto: 'Tem tolerância até o dia 17. A partir do dia 18 sem pagamento nem comprovante, os agendamentos pausam até regularizar — suas clientes veem um aviso com botão para o seu WhatsApp. Pagou, volta tudo na hora.' },
      { titulo: 'No teste, só o WhatsApp', texto: 'No período de teste o plano é grátis; só o uso de WhatsApp acima de R$ 5,00 no mês é cobrado, com fatura no dia 1º. O histórico mostra mês a mês o que já foi pago e o que está aberto.' },
    ],
    dica: 'Não precisa pagar adiantado: a fatura de cada mês abre no dia 1º.',
  },
  perfil: {
    intro: 'O Perfil é a identidade do salão: é o que a cliente vê ao abrir seu link de agendamento e no site.',
    secoes: [
      { titulo: 'Nome, logo e cores', texto: 'O nome de exibição, a logo e as cores aparecem na tela de entrada da cliente e no site, deixando tudo com a cara do seu salão.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692485471-9b32d737.jpg', legenda: 'O Perfil da empresa: nome de exibição, logo e cores.' },
      { titulo: 'Pix com valor exato', texto: 'Cadastre sua chave Pix e a cidade do recebedor. O sistema gera o QR já com o valor do serviço — a cliente não digita valor nenhum. Se ela juntar dois serviços (manicure + pedicure), sai um Pix único com a soma.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692486896-46c08173.jpg', legenda: 'O cadastro do Pix com valor exato: chave e cidade do recebedor.' },
      { titulo: 'WhatsApp e sua conta', texto: 'Mantenha o WhatsApp da empresa atualizado: é o número que envia confirmações e lembretes. Em Minha conta, você troca seu usuário, e-mail e senha quando quiser.' },
      { titulo: 'Endereço do negócio', texto: 'Cadastre rua, número, bairro e cidade. Com o endereço salvo, a confirmação e os lembretes no WhatsApp levam o link "Como chegar" no mapa.' },
      { titulo: 'Sinal via Pix (Intermediário e Completo)', texto: 'Ative para cobrar um sinal que segura o horário: valor fixo ou porcentagem do serviço, com prazo para pagar (padrão 15 minutos). Pagou, confirma sozinho; não pagou, o horário libera. Defina também com quantas horas de antecedência o cancelamento devolve o sinal. O dinheiro cai na sua chave Pix e pode ser sacado na aba Financeiro.' },
      { titulo: 'Avaliação no Google', texto: 'Cole o link de avaliação do seu negócio no Google. Com a mensagem automática ligada na aba WhatsApp, a cliente recebe o pedido de avaliação algumas horas depois do atendimento — no máximo uma vez a cada 90 dias.' },
    ],
    dica: 'Depois de trocar logo ou cores, abra seu link de agendamento para conferir como ficou para a cliente.',
  },
  folgas: {
    intro: 'Férias e folgas bloqueiam horários sem mexer na grade fixa de trabalho. Perfeito para feriado, férias ou aquela saída mais cedo.',
    secoes: [
      { titulo: 'Marque a folga', texto: 'Escolha se é da empresa inteira ou de uma profissional. Para dias inteiros, informe a data de início e de fim. Para sair mais cedo num dia, bloqueie só algumas horas daquele dia.', imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692094819-56e10b21.jpg', legenda: 'O formulário de folga: para quem, tipo e datas.' },
      { titulo: 'Os horários somem na hora', texto: 'Os horários bloqueados desaparecem da agenda da cliente imediatamente, e ninguém consegue agendar neles. Se já houver agendamentos no período, o sistema avisa quantos são — mas não cancela nada sozinho.' },
      { titulo: 'Libere quando voltar', texto: 'Para liberar de novo, é só remover a folga da lista. Profissionais veem as próprias folgas e as da empresa, mas só o responsável marca e remove.' },
    ],
    dica: 'Marque as férias com antecedência: assim nenhuma cliente agenda num dia que você não vai estar.',
  },
};

export default function Tutoriais() {
  const { chave: chaveUrl } = useParams();
  const navigate = useNavigate();
  const [tutoriais, setTutoriais] = useState<Tutorial[]>([]);
  const [ativo, setAtivo] = useState<string>('');
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    api<{ tutoriais: Tutorial[] }>('/api/tutoriais')
      .then((r) => {
        setTutoriais(r.tutoriais);
        const inicial = r.tutoriais.find((t) => t.chave === chaveUrl) ?? r.tutoriais[0];
        if (inicial) setAtivo(inicial.chave);
      })
      .catch(() => setTutoriais([]))
      .finally(() => setCarregando(false));
    }, [chaveUrl]);

  function trocarAba(chave: string) {
    setAtivo(chave);
    navigate(`/tutoriais/${chave}`, { replace: true });
  }

  const atual = tutoriais.find((t) => t.chave === ativo);

  return (
    <div className="landing">
      <header className="landing-topo">
        <a className="landing-logo" href="/"><img src="https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796675331297-5cf89d73.png" alt="PlinWeb" /></a>
        <nav className="landing-nav">
          <a href="/">Início</a>
          <a href="/#planos">Planos</a>
          <a href="/#perguntas">Perguntas</a>
        </nav>
        <Link className="btn" to="/cadastro">Cadastrar minha empresa</Link>
      </header>

      <main className="tutoriais-main">
        <p className="landing-eyebrow">Aprenda a usar</p>
        <h1 className="tutoriais-titulo">Tutoriais</h1>
        <p className="tutoriais-sub">Um vídeo curto e um guia escrito para cada parte do painel. Assista ou leia, no seu ritmo.</p>

        {carregando ? (
          <p className="muted" style={{ textAlign: 'center' }}>Carregando tutoriais…</p>
        ) : tutoriais.length === 0 ? (
          <div className="card" style={{ textAlign: 'center' }}>
            <p>Os vídeos de tutorial estão sendo preparados. Volte em breve!</p>
          </div>
        ) : (
          <>
            <div className="abas tutoriais-abas">
              {tutoriais.map((t) => (
                <button key={t.chave} className={ativo === t.chave ? 'ativa' : ''} onClick={() => trocarAba(t.chave)}>
                  {t.titulo}
                </button>
              ))}
            </div>
            {atual && (
              <section className="card tutoriais-cartao">
                <h2>{atual.titulo}</h2>
                <p className="muted">{atual.descricao}</p>
                {atual.video_url ? (
                  <video key={atual.video_url} className="tutoriais-video" src={atual.video_url} controls playsInline preload="metadata" />
                ) : (
                  <div className="tutoriais-em-breve">
                    <span className="tutoriais-play">▶</span>
                    <p><strong>Vídeo em breve</strong></p>
                    <p className="muted">Este tutorial está sendo gravado. Enquanto isso, leia o guia abaixo — ele explica tudo passo a passo.</p>
                  </div>
                )}
                {GUIAS[atual.chave] && (
                  <div className="tutoriais-guia">
                    <h3>Guia escrito: {atual.titulo}</h3>
                    <p>{GUIAS[atual.chave].intro}</p>
                    {GUIAS[atual.chave].secoes.map((s, i) => (
                      <div key={i} className={i % 2 === 1 ? 'tutoriais-secao invertida' : 'tutoriais-secao'}>
                        <div className="tutoriais-secao-texto">
                          <h4>{i + 1}. {s.titulo}</h4>
                          <p>{s.texto}</p>
                        </div>
                        {s.imagem && (
                          <figure className="tutoriais-figura">
                            <img src={s.imagem} alt={s.legenda ?? s.titulo} loading="lazy" />
                            {s.legenda && <figcaption>{s.legenda}</figcaption>}
                          </figure>
                        )}
                      </div>
                    ))}
                    {GUIAS[atual.chave].dica && <p className="tutoriais-dica"><strong>Dica:</strong> {GUIAS[atual.chave].dica}</p>}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>

      <footer className="landing-rodape">
        <p><strong>PlinWeb</strong> — sistema de agendamento online para negócios que trabalham com horário marcado.</p>
        <p className="muted">Plin Web · pw.tec.br</p>
      </footer>
    </div>
  );
}
