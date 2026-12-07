const WHATSAPP = '5551989477910';
const EMAIL = 'christopher.feilstrecker@gmail.com';
const linkWhats = (texto: string) => `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(texto)}`;

const beneficios = [
  {
    titulo: 'Sua cliente agenda sozinha, a qualquer hora',
    texto: 'Ela recebe o link do seu salão no WhatsApp, escolhe a profissional, o serviço e o horário livre. Sem esperar você responder, sem caderno e sem planilha.',
  },
  {
    titulo: 'Sem aplicativo e sem senha',
    texto: 'Nada para baixar e nenhuma conta para criar. A cliente informa só nome e telefone e agenda em menos de um minuto, direto no navegador do celular.',
  },
  {
    titulo: 'Confirmação e lembretes no seu WhatsApp',
    texto: 'As mensagens saem do número do seu próprio salão. A cliente confirma a presença com um toque no botão, e os lembretes reduzem as faltas.',
  },
  {
    titulo: 'Agenda sem conflito de horários',
    texto: 'Cada serviço bloqueia exatamente o tempo dele, com o preço e a duração de cada profissional. Uma coloração de duas horas nunca cai no espaço de uma escova.',
  },
  {
    titulo: 'Pix com o valor exato',
    texto: 'A cliente paga pelo Pix gerado com o valor certinho do serviço, ou de vários serviços juntos. Você só marca como pago na agenda.',
  },
  {
    titulo: 'Financeiro sem dor de cabeça',
    texto: 'Veja quanto entrou por dia, semana e mês, já descontando o custo dos produtos de cada serviço e as comissões da equipe. Lucro claro, sem conta de cabeça.',
  },
];

const passos = [
  { titulo: 'A cliente chama no WhatsApp', texto: 'Ela recebe a resposta automática com o link de agendamento do seu salão: pw.tec.br/seu-salao.' },
  { titulo: 'Ela agenda em menos de um minuto', texto: 'Nome, telefone, profissional, serviço e horário. A página usa o nome, a logo e as cores do seu negócio.' },
  { titulo: 'Você só acompanha a agenda', texto: 'O horário cai na sua agenda na hora, a cliente recebe a confirmação no WhatsApp e você trabalha sem interrupção.' },
];

const planos = [
  {
    nome: 'Básico',
    preco: '19,90',
    resumo: 'Para quem atende sozinha e quer sair do caderno.',
    itens: ['Agendamento online pelo link do seu salão', 'Confirmação automática no WhatsApp após agendar', 'Página com sua logo e suas cores', 'Agenda da profissional com horários por serviço', 'Pix com valor exato para suas clientes'],
    destaque: false,
  },
  {
    nome: 'Intermediário',
    preco: '29,90',
    resumo: 'Para reduzir faltas e organizar a rotina.',
    itens: ['Tudo do plano Básico', 'Lembrete no WhatsApp 1 dia antes', 'Lembrete na manhã do atendimento', 'Botão para a cliente confirmar presença', 'Cancelamento pelo WhatsApp com horário liberado'],
    destaque: true,
  },
  {
    nome: 'Completo',
    preco: '49,00',
    resumo: 'Para salões com equipe e controle total.',
    itens: ['Tudo do plano Intermediário', 'Várias profissionais, cada uma com sua agenda', 'Financeiro completo: receita, custos e lucro', 'Custo de produto por serviço e comissões', 'Acesso individual para cada profissional'],
    destaque: false,
  },
];

const perguntas = [
  {
    pergunta: 'A cliente precisa baixar aplicativo ou criar senha para agendar?',
    resposta: 'Não. Ela abre o link do seu salão no navegador do celular, informa nome e telefone e agenda. Sem aplicativo, sem cadastro e sem senha.',
  },
  {
    pergunta: 'Como funciona o agendamento pelo WhatsApp?',
    resposta: 'Quando a cliente chama seu salão no WhatsApp, ela recebe a resposta com o link de agendamento. Depois de agendar, a confirmação chega no WhatsApp dela, enviada pelo número do seu próprio salão. Nos planos Intermediário e Completo, ela também recebe lembretes antes do horário.',
  },
  {
    pergunta: 'Serve para manicure, pedicure e cabeleireira autônoma?',
    resposta: 'Serve. O PlinWeb foi feito para salão de beleza, cabeleireiras, manicures, pedicures, esmalterias e estúdios de beleza, de quem atende sozinha até equipes com várias profissionais.',
  },
  {
    pergunta: 'Posso testar antes de pagar?',
    resposta: 'Pode. Você começa com um período de teste gratuito para usar com suas clientes de verdade e só paga se fizer sentido para o seu salão. Sem cartão de crédito.',
  },
  {
    pergunta: 'Como recebo os pagamentos das clientes?',
    resposta: 'O sistema gera um Pix com o valor exato do serviço agendado, usando a sua chave Pix. A cliente paga e você marca como pago na agenda. Também dá para juntar vários serviços em um único Pix.',
  },
  {
    pergunta: 'Preciso instalar algum programa?',
    resposta: 'Não. O PlinWeb funciona no navegador, no celular ou no computador. A gente deixa seu salão configurado e você já começa a receber agendamentos.',
  },
];

export default function Landing() {
  return (
    <div className="landing">
      <header className="landing-topo">
        <a className="landing-logo" href="/">Plin<span>Web</span></a>
        <nav className="landing-nav">
          <a href="#como-funciona">Como funciona</a>
          <a href="#planos">Planos</a>
          <a href="#perguntas">Perguntas</a>
          <a className="btn" href={linkWhats('Olá! Quero conhecer o PlinWeb para o meu salão.')} target="_blank" rel="noreferrer">Falar no WhatsApp</a>
        </nav>
      </header>

      <main>
        <section className="landing-hero">
          <div className="landing-hero-texto">
          <p className="landing-selo">Sistema de agendamento online para salão de beleza</p>
          <h1>Sua agenda cheia, sem você parar de atender para responder o WhatsApp</h1>
          <p className="landing-sub">
            Com o PlinWeb, sua cliente agenda sozinha pelo link do seu salão, recebe a confirmação no WhatsApp
            e você acompanha tudo em uma agenda organizada, com financeiro e Pix com valor exato.
            Feito para salões de beleza, cabeleireiras, manicures e pedicures.
          </p>
          <div className="landing-ctas">
            <a className="btn btn-grande" href="/cadastro">Cadastrar minha empresa</a>
            <a className="btn btn-secundario btn-grande" href={linkWhats('Olá! Quero testar o PlinWeb no meu salão.')} target="_blank" rel="noreferrer">Falar no WhatsApp</a>
          </div>
          <p className="landing-nota">Teste gratuito, sem cartão de crédito. Planos a partir de R$ 19,90/mês.</p>
          <div className="landing-numeros">
            <div><strong>1 min</strong><span>para a cliente agendar</span></div>
            <div><strong>24h</strong><span>sua agenda aberta</span></div>
            <div><strong>R$ 19,90</strong><span>plano inicial por mês</span></div>
          </div>
          </div>
          <div className="landing-mock" aria-hidden="true">
            <div className="mock-fone">
              <div className="mock-cabecalho">Salão da Maria</div>
              <p className="mock-msg">Oi! Quero marcar um horário 💇‍♀️</p>
              <p className="mock-msg mock-msg-salao">Olá! Agende pelo nosso site: pw.tec.br/salao-da-maria</p>
              <p className="mock-msg mock-msg-salao">✓ Corte feminino com Maria, sábado às 10h. Toque para confirmar sua presença.</p>
            </div>
            <div className="mock-agenda">
              <strong>Agenda de sábado</strong>
              <div><span>09:00</span> Escova — Ana</div>
              <div><span>10:00</span> Corte feminino — Juliana <em>✓ confirmada</em></div>
              <div><span>11:30</span> Manicure — Carla</div>
              <div><span>14:00</span> Coloração — Beatriz</div>
            </div>
          </div>
        </section>

        <section className="landing-secao" id="beneficios">
          <p className="landing-eyebrow">Benefícios</p>
          <h2>Agendamento online que trabalha por você</h2>
          <p className="landing-secao-sub">Tudo o que um salão pequeno precisa para organizar a agenda, reduzir faltas e enxergar o dinheiro, sem sistema complicado e sem mensalidade cara.</p>
          <div className="landing-grade">
            {beneficios.map((b) => (
              <article className="landing-card" key={b.titulo}>
                <h3>{b.titulo}</h3>
                <p>{b.texto}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-secao" id="como-funciona">
          <p className="landing-eyebrow">Passo a passo</p>
          <h2>Como funciona</h2>
          <div className="landing-grade landing-grade-3">
            {passos.map((p, i) => (
              <article className="landing-card" key={p.titulo}>
                <span className="landing-numero">{i + 1}</span>
                <h3>{p.titulo}</h3>
                <p>{p.texto}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-secao" id="planos">
          <p className="landing-eyebrow">Planos</p>
          <h2>Planos simples, sem surpresa</h2>
          <p className="landing-secao-sub">Mensalidade fixa, sem taxa sobre seus atendimentos e sem fidelidade. Comece com o teste gratuito e escolha o plano do tamanho do seu salão.</p>
          <div className="landing-grade landing-grade-3">
            {planos.map((p) => (
              <article className={`landing-card landing-plano${p.destaque ? ' destaque' : ''}`} key={p.nome}>
                {p.destaque && <span className="landing-etiqueta">Mais escolhido</span>}
                <h3>{p.nome}</h3>
                <p className="landing-preco">R$ {p.preco}<span>/mês</span></p>
                <p>{p.resumo}</p>
                <ul>
                  {p.itens.map((item) => <li key={item}>{item}</li>)}
                </ul>
                <a className="btn" href={`/cadastro?plano=${p.nome === 'Básico' ? 'basico' : p.nome === 'Intermediário' ? 'intermediario' : 'completo'}`}>Testar o {p.nome}</a>
              </article>
            ))}
          </div>
          <p className="landing-nota">As mensagens de lembrete no WhatsApp custam R$ 0,04 por mensagem entregue, cobradas junto com a mensalidade. A confirmação logo após o agendamento normalmente não custa nada.</p>
          <article className="landing-card landing-adicional">
            <h3>Adicional: site do seu salão por R$ 9,90/mês</h3>
            <p>Em qualquer plano, seu salão ganha uma página completa em <strong>pw.tec.br/seu-salao/site</strong>: foto de capa, sobre o salão, serviços com preços, equipe, fotos do seu trabalho e botão de agendar. Você edita textos e fotos direto no painel, sem precisar de programador. Perfeito para a bio do Instagram e para aparecer nas buscas do Google.</p>
            <a className="btn" href={linkWhats('Olá! Quero o adicional de site do PlinWeb.')} target="_blank" rel="noreferrer">Quero meu site</a>
          </article>
        </section>

        <section className="landing-secao" id="perguntas">
          <p className="landing-eyebrow">Dúvidas</p>
          <h2>Perguntas frequentes</h2>
          <div className="landing-faq">
            {perguntas.map((q) => (
              <details key={q.pergunta}>
                <summary>{q.pergunta}</summary>
                <p>{q.resposta}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="landing-secao landing-final">
          <h2>Pronta para organizar a agenda do seu salão?</h2>
          <p>Chama no WhatsApp, a gente configura seu salão e você já começa a receber agendamentos com o seu link próprio.</p>
          <div className="landing-ctas">
            <a className="btn btn-grande" href={linkWhats('Olá! Quero começar a usar o PlinWeb.')} target="_blank" rel="noreferrer">Começar agora</a>
            <a className="btn btn-secundario btn-grande" href="/salao-teste">Testar como cliente</a>
          </div>
        </section>
      </main>

      <footer className="landing-rodape">
        <p><strong>PlinWeb</strong> — sistema de agendamento online para salões de beleza, cabeleireiras, manicures e pedicures.</p>
        <p>Contato: <a href={linkWhats('Olá! Vim pelo site do PlinWeb.')} target="_blank" rel="noreferrer">WhatsApp (51) 98947-7910</a> · <a href={`mailto:${EMAIL}`}>{EMAIL}</a></p>
        <p className="muted">Plin Web · pw.tec.br</p>
      </footer>

      <a className="landing-whats-fixo" href={linkWhats('Olá! Quero conhecer o PlinWeb.')} target="_blank" rel="noreferrer" aria-label="Falar no WhatsApp">
        <svg viewBox="0 0 32 32" width="28" height="28" fill="currentColor" aria-hidden="true"><path d="M16 3C9.4 3 4 8.3 4 14.9c0 2.6.8 5 2.3 7.1L4 29l7.2-2.2c1.5.8 3.1 1.2 4.8 1.2 6.6 0 12-5.3 12-11.9C28 8.3 22.6 3 16 3zm5.9 16.9c-.2.7-1.5 1.4-2.1 1.4-.5.1-1.2.2-3.9-.8-3.3-1.3-5.4-4.7-5.6-4.9-.2-.2-1.3-1.8-1.3-3.4s.8-2.4 1.1-2.7c.3-.3.6-.4.8-.4h.6c.2 0 .4 0 .7.5.3.6.9 2.2 1 2.4.1.2.1.4 0 .7-.1.2-.2.4-.3.6-.2.2-.3.4-.5.6-.2.2-.3.4-.1.7.2.3.8 1.3 1.7 2.1 1.2 1.1 2.2 1.4 2.5 1.6.3.2.5.1.7-.1.2-.2.7-.9.9-1.2.2-.3.4-.2.7-.1.3.1 1.9.9 2.2 1.1.3.2.5.2.6.4 0 .1 0 .8-.2 1.5z"/></svg>
      </a>
    </div>
  );
}
