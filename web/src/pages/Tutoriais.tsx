import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';

type Tutorial = { chave: string; titulo: string; descricao: string; video_url: string | null; ordem: number };

/** Guias escritos de cada aba (complementam os vídeos). */
const GUIAS: Record<string, { intro: string; passos: string[]; dica?: string; imagem?: string; legenda?: string }> = {
  comecando: {
    intro: 'Bem-vindo ao PlinWeb! Você tem dois links: o de agendamento (para suas clientes) e o do painel (para você). O painel é onde você cadastra tudo; a cliente só usa o link de agendamento.',
    passos: [
      'Cadastre quem atende em Equipe: nome, foto, especialidade e os horários de trabalho de cada profissional.',
      'Cadastre os serviços em Serviços, com preço e duração para cada profissional que faz aquele serviço.',
      'Em Perfil, coloque o nome do salão, a logo, as cores e o WhatsApp da empresa. É isso que a cliente vê ao abrir seu link.',
      'Compartilhe seu link de agendamento (pw.tec.br/seu-salao) no Instagram, no WhatsApp e onde mais quiser. A cliente entra só com nome e telefone, escolhe profissional, serviço e horário — sem baixar aplicativo e sem criar senha.',
      'Quando a cliente agenda, ela recebe a confirmação no WhatsApp e o horário aparece na sua Agenda.',
    ],
    dica: 'Você tem 2 meses grátis para testar tudo com calma. Nesse período, só o uso de WhatsApp acima de R$ 5,00 no mês é cobrado.',
  },
  agenda: {
    intro: 'A Agenda mostra todos os agendamentos do dia, com serviço, cliente, telefone e valor. É aqui que você acompanha o movimento do salão.',
    imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692080827-9bf69c89.jpg',
    legenda: 'A Agenda do dia, com os botões Marcar pago, Concluir e Cancelar.',
    passos: [
      'Use o campo Dia para ver qualquer data. Se tiver mais de uma profissional, filtre pelo nome dela.',
      'Quando o atendimento terminar, toque em Concluir. Só serviços concluídos entram no Financeiro.',
      'Se a cliente pagou por Pix, toque em Marcar pago quando o dinheiro cair na sua conta. Ela vê o "✓ Pago" no agendamento dela.',
      'Se precisar desmarcar, toque em Cancelar: o horário volta a ficar livre para outra cliente.',
      '"✓ Presença confirmada" significa que a cliente respondeu confirmando pelo WhatsApp.',
      'Se aparecer "telefone incorreto", a pessoa daquele número avisou que não fez o agendamento — o horário já foi liberado.',
    ],
    dica: 'Profissional com login próprio vê só a própria agenda (a menos que você libere ver as outras em Equipe).',
  },
  equipe: {
    intro: 'Em Equipe você cadastra as profissionais do salão, os horários de cada uma e quem pode entrar no sistema.',
    imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692082952-37d96bef.jpg',
    legenda: 'Horários de trabalho da profissional e o card Acesso ao sistema, onde você cria o login dela.',
    passos: [
      'Em Cadastrar profissional, preencha nome, especialidade, uma descrição curta e a foto. A foto e a descrição aparecem no site do salão.',
      'Selecione a profissional e cadastre os Horários de trabalho dela (dia da semana, início e fim). Só os horários dentro dessa grade ficam disponíveis para agendar.',
      'Para dar acesso ao sistema, abra Acesso ao sistema e toque em Criar login de acesso: defina usuário e senha inicial e marque as abas que ela pode ver.',
      'As abas marcadas valem na hora. Pagamento e Equipe nunca aparecem para profissionais. Serviços, WhatsApp e Site são só leitura para elas.',
      '"Pode ver outros profissionais" libera a agenda e o financeiro de todas; sem isso, ela só enxerga os próprios números.',
      'Esqueceu a senha? Use Trocar senha. Saiu da empresa? Use Excluir login.',
    ],
    dica: 'Nos planos Básico e Intermediário é 1 profissional; no Completo, quantas precisar.',
  },
  servicos: {
    intro: 'Em Serviços você cadastra o que o salão oferece. Cada serviço pode ter preço e duração diferentes para cada profissional.',
    imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692084879-6f3cf4e4.jpg',
    legenda: 'A lista de serviços, com preço e duração de cada profissional.',
    passos: [
      'Em Cadastrar serviço, escreva o nome e uma descrição curta (ela aparece para a cliente).',
      'Selecione quem faz esse serviço e informe o preço e a duração de cada profissional. O tempo bloqueado na agenda é exatamente essa duração.',
      'Se o serviço gasta produto (tintura, por exemplo), marque Adicionar produto e informe o valor: esse custo é descontado no Financeiro para você saber o lucro real.',
      'Na Consulta, você vê todos os serviços e pode Editar ou Excluir quando precisar.',
      'Serviço que você não quer mais oferecer? Exclua ou deixe sem profissional vinculado: ele some das opções da cliente.',
    ],
    dica: 'Preço por profissional é ótimo quando uma profissional experiente cobra mais pelo mesmo serviço.',
  },
  financeiro: {
    intro: 'O Financeiro soma só os serviços concluídos e mostra quanto entrou, quanto custou e quanto sobrou. Disponível no plano Completo.',
    imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692086327-ea6c9629.jpg',
    legenda: 'O Financeiro do período: receita, custos, comissão, WhatsApp e lucro.',
    passos: [
      'Escolha o período (De e Até) e toque em Consultar.',
      'Receita é a soma dos serviços concluídos. Custo de produtos vem dos produtos cadastrados em cada serviço.',
      'Comissão é o valor que você combinou com profissionais terceirizadas, registrado ao concluir o atendimento.',
      'WhatsApp (Meta) é o custo das mensagens entregues no período, já descontado do lucro.',
      'A tabela mostra o resultado dia a dia, para você enxergar os dias fortes e fracos do salão.',
      'Profissional com acesso ao Financeiro vê somente os próprios números.',
    ],
    dica: 'Para o lucro ficar certo, lembre de concluir os atendimentos na Agenda e cadastrar os produtos dos serviços.',
  },
  whatsapp: {
    intro: 'As mensagens saem pelo WhatsApp da sua empresa: a confirmação logo após o agendamento e, nos planos Intermediário e Completo, os lembretes.',
    imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692088185-9992bcb3.jpg',
    legenda: 'A aba WhatsApp: custos explicados, lembretes automáticos e o contador do mês.',
    passos: [
      'Cadastre o número do salão em Perfil (WhatsApp da empresa). É por ele que as clientes recebem as mensagens.',
      'A confirmação é enviada assim que a cliente agenda. Ela pode tocar em "Confirmar presença" na própria conversa.',
      'Lembrete 1 dia antes e Lembrete na manhã do dia: ligue ou desligue quando quiser. Eles ajudam a reduzir faltas.',
      'Custos, sem complicação: mensagem da cliente é grátis; sua resposta automática logo em seguida é grátis até 1.000 por mês; só o lembrete em outro dia custa 4 centavos por mensagem entregue.',
      'O contador do mês mostra quantas mensagens já foram e quanto ainda resta da franquia grátis.',
    ],
    dica: 'Responder manualmente pelo aplicativo WhatsApp Business nunca custa nada.',
  },
  site: {
    intro: 'O Site é a página completa do seu salão (pw.tec.br/seu-salao/site), com fotos, serviços, preços e botão de agendar. É um adicional de R$ 9,90/mês em qualquer plano.',
    imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692090032-a2801f8d.jpg',
    legenda: 'A aba Site: escolha do modelo e os textos da página do salão.',
    passos: [
      'Escolha o modelo: Elegante, Minimalista ou Preto moderno. Tocou, salvou — pode trocar quando quiser.',
      'Preencha a frase da capa, o Sobre nós e as fotos: fachada, capa e até 8 fotos do seu trabalho.',
      'Promoções: escolha serviços com preço especial; a cliente agenda direto pelo botão e paga o preço promocional.',
      'Combos especiais: junte serviços com preço fechado; o botão abre o WhatsApp do salão para fechar o pacote.',
      'Destaques do Instagram: suba as fotos dos seus melhores trabalhos com legenda e link do post.',
      'Depoimentos: cadastre avaliações de clientes (com foto, se quiser). Serviços, equipe e horários entram automaticamente do seu cadastro.',
      'Quer seu próprio domínio (ex.: seusalao.com.br)? Fale com o suporte: a gente registra e configura por R$ 40/ano; se você já tem o domínio, apontar é grátis.',
    ],
    dica: 'Coloque o link do site na bio do Instagram: a cliente vê seu trabalho e já agenda dali.',
  },
  pagamento: {
    intro: 'Aqui você paga a mensalidade do PlinWeb e acompanha o histórico. A mensalidade vence todo dia 10.',
    imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692091708-824ef98f.jpg',
    legenda: 'A aba Pagamento: situação do teste e o histórico de mensalidades.',
    passos: [
      'O valor do mês aparece com o QR Code Pix e o código copia e cola, já com o valor exato (plano + site, se tiver + WhatsApp do mês anterior).',
      'Pague pelo app do seu banco e envie o comprovante aqui na aba. Seu acesso continua liberado enquanto confirmamos.',
      'Tem tolerância até o dia 17. A partir do dia 18 sem pagamento nem comprovante, os agendamentos pausam até regularizar — suas clientes veem um aviso com botão para o seu WhatsApp.',
      'No período de teste o plano é grátis; só o WhatsApp acima de R$ 5,00 no mês é cobrado, com fatura no dia 1º.',
      'O histórico mostra mês a mês o que já foi pago e o que está aberto.',
    ],
    dica: 'Não precisa pagar adiantado: a fatura de cada mês abre no dia 1º.',
  },
  perfil: {
    intro: 'O Perfil é a identidade do salão: é o que a cliente vê ao abrir seu link de agendamento e no site.',
    imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692093240-aba1efd5.jpg',
    legenda: 'O Perfil da empresa: nome, logo, cores e o Pix com valor exato.',
    passos: [
      'Nome de exibição, logo e cores: aparecem na tela de login da cliente e no site, deixando tudo com a cara do seu salão.',
      'Pix com valor exato: cadastre sua chave Pix e a cidade do recebedor. O sistema gera o QR já com o valor do serviço — a cliente não digita valor nenhum.',
      'Se a cliente juntar dois serviços (manicure + pedicure), o sistema gera um Pix único com a soma.',
      'WhatsApp da empresa: o número que envia confirmações e lembretes. Mantenha atualizado.',
      'Em Minha conta, você troca seu usuário, e-mail e senha quando quiser.',
    ],
    dica: 'Depois de trocar logo ou cores, abra seu link de agendamento para conferir como ficou para a cliente.',
  },
  folgas: {
    intro: 'Férias e folgas bloqueiam horários sem mexer na grade fixa de trabalho. Perfeito para feriado, férias ou aquela saída mais cedo.',
    imagem: 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796692094819-56e10b21.jpg',
    legenda: 'A aba Férias e folgas: bloqueie dias inteiros ou só algumas horas.',
    passos: [
      'Escolha se a folga é da empresa inteira ou de uma profissional.',
      'Para dias inteiros, informe a data de início e de fim (férias, por exemplo).',
      'Para sair mais cedo num dia, marque só aquele dia e informe o horário de início e fim do bloqueio.',
      'Os horários bloqueados somem da agenda da cliente na hora, e ninguém consegue agendar neles.',
      'Se já houver agendamentos no período, o sistema avisa quantos são — mas não cancela nada sozinho; você decide o que fazer com eles.',
      'Para liberar de novo, é só remover a folga da lista.',
    ],
    dica: 'Profissionais veem as próprias folgas e as da empresa, mas só o responsável marca e remove.',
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
                    {GUIAS[atual.chave].imagem && (
                      <figure className="tutoriais-figura">
                        <img src={GUIAS[atual.chave].imagem} alt={GUIAS[atual.chave].legenda ?? atual.titulo} loading="lazy" />
                        {GUIAS[atual.chave].legenda && <figcaption>{GUIAS[atual.chave].legenda}</figcaption>}
                      </figure>
                    )}
                    <ol>
                      {GUIAS[atual.chave].passos.map((p, i) => <li key={i}>{p}</li>)}
                    </ol>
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
