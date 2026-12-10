const WHATSAPP = '5551989477910';
const EMAIL = 'contato@pw.tec.br';
const FACEBOOK = 'https://www.facebook.com/profile.php?id=100092973304466';
const INSTAGRAM = 'https://www.instagram.com/plinweb.oficial';
const linkWhats = (texto: string) => `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(texto)}`;

const segmentos = [
  { nome: 'Salões de beleza', icone: '✂️' },
  { nome: 'Barbearias', icone: '💈' },
  { nome: 'Manicure e pedicure', icone: '💅' },
  { nome: 'Massagem', icone: '👐' },
  { nome: 'Pilates', icone: '🧘' },
  { nome: 'Quiropraxia', icone: '🦴' },
  { nome: 'Estética', icone: '✨' },
  { nome: 'Cílios e sobrancelhas', icone: '👁️' },
  { nome: 'Maquiagem', icone: '💄' },
  { nome: 'Clínicas e consultórios', icone: '🩺' },
];

const beneficios = [
  {
    titulo: 'Seu cliente agenda sozinho, a qualquer hora',
    texto: 'Ele recebe o link do seu negócio no WhatsApp, escolhe o profissional, o serviço e o horário livre. Sem esperar você responder, sem caderno e sem planilha.',
  },
  {
    titulo: 'Sem aplicativo e sem senha',
    texto: 'Nada para baixar e nenhuma conta para criar. O cliente informa só nome e telefone e agenda em menos de um minuto, direto no navegador do celular.',
  },
  {
    titulo: 'Confirmação e lembretes no seu WhatsApp',
    texto: 'As mensagens saem do número do seu próprio negócio. O cliente confirma a presença com um toque no botão, e os lembretes reduzem as faltas.',
  },
  {
    titulo: 'Agenda sem conflito de horários',
    texto: 'Cada serviço bloqueia exatamente o tempo dele, com o preço e a duração de cada profissional. Um atendimento de duas horas nunca cai no espaço de um de trinta minutos.',
  },
  {
    titulo: 'Pix com o valor exato',
    texto: 'O cliente paga pelo Pix gerado com o valor certinho do serviço, ou de vários serviços juntos. Você só marca como pago na agenda.',
  },
  {
    titulo: 'Férias e folgas sem bagunça',
    texto: 'Vai viajar, tirar folga ou sair mais cedo um dia? Marque na aba Férias e folgas e aqueles horários somem da agenda automaticamente, para a empresa inteira ou só para um profissional. Sem precisar mexer nos horários de trabalho.',
  },
  {
    titulo: 'Sinal via Pix que se confirma sozinho',
    texto: 'Cobre um sinal para segurar o horário: a cliente paga o Pix e a confirmação é automática, sem você conferir comprovante. Se ela não pagar no prazo, o horário libera sozinho. Nos planos Intermediário e Completo.',
  },
  {
    titulo: 'Mensagens que trazem a cliente de volta',
    texto: 'Aniversário com a sua oferta, recado para quem sumiu há semanas e pedido de avaliação no Google depois do atendimento — tudo automático no WhatsApp, com a sua frase de brinde ou desconto. Nos planos Intermediário e Completo.',
  },
  {
    titulo: 'Pacotes de sessões sem caderninho',
    texto: 'Venda pacotes como "10 sessões de massagem": o saldo fica na ficha da cliente, cada atendimento abate uma sessão e a receita entra no financeiro na venda. Nos planos Intermediário e Completo.',
  },
  {
    titulo: 'Atendente IA no WhatsApp do salão',
    texto: 'Adicional de R$ 49,90/mês: uma atendente virtual responde suas clientes na hora com preços, horários e endereço — e agenda pela conversa, sem você parar o atendimento. Inclui até R$ 20 de uso da IA por mês; acima disso, só o excedente entra na fatura seguinte. Quando ela não sabe, chama você.',
  },
  {
    titulo: 'Turmas de pilates, yoga e funcional',
    texto: 'Serviço em turma? Defina as vagas por horário e várias clientes agendam a mesma aula até encher. A cliente vê quantas vagas restam e você acompanha a turma na agenda.',
  },
  {
    titulo: 'Lista de espera que preenche cancelamentos',
    texto: 'Cancelou um horário? O sistema oferece a vaga pelo WhatsApp para quem estava esperando, na ordem da fila. Agenda cheia sem você correr atrás. No plano Completo.',
  },
  {
    titulo: 'Financeiro sem dor de cabeça',
    texto: 'Veja quanto entrou por dia, semana e mês, já descontando o custo dos produtos de cada serviço e as comissões da equipe. Lucro claro, sem conta de cabeça.',
  },
];

const passos = [
  { titulo: 'O cliente chama no WhatsApp', texto: 'Ele recebe a resposta automática com o link de agendamento do seu negócio: pw.tec.br/seu-negocio.' },
  { titulo: 'Ele agenda em menos de um minuto', texto: 'Nome, telefone, profissional, serviço e horário. A página usa o nome, a logo e as cores do seu negócio.' },
  { titulo: 'Você só acompanha a agenda', texto: 'O horário cai na sua agenda na hora, o cliente recebe a confirmação no WhatsApp e você trabalha sem interrupção.' },
];

const planos = [
  {
    nome: 'Básico',
    preco: '19,90',
    resumo: 'Para quem atende sozinho e quer sair do caderno.',
    itens: ['Agendamento online pelo link do seu negócio', 'Confirmação automática no WhatsApp com botão de confirmar presença', 'Página com sua logo e suas cores', 'Agenda com horários por serviço e por profissional', 'Agendamento manual e retorno recorrente (toda semana, a cada 15 dias ou todo mês)', 'Ficha da cliente com observações e aniversário', 'Lista de aniversariantes e de clientes que sumiram', 'Link "Como chegar" no mapa junto da confirmação', 'Pix com valor exato para seus clientes', 'Férias e folgas com bloqueio automático de horários', 'Proteção contra telefone digitado errado ("Não fui eu")'],
    destaque: false,
  },
  {
    nome: 'Intermediário',
    preco: '29,90',
    resumo: 'Para reduzir faltas e organizar a rotina.',
    itens: ['Tudo do plano Básico', 'Lembretes no WhatsApp 1 dia antes e na manhã do atendimento', 'Financeiro completo: receita, custos, comissões e lucro', 'Despesas e contas a pagar com demonstrativo mensal do resultado', 'Custo de produto descontado por serviço', 'Controle de estoque de produtos com alerta de estoque baixo', 'Venda de produtos pelo link de agendamento: a cliente reserva e paga no Pix, cartão ou dinheiro', 'Sinal via Pix com confirmação automática (acaba o calote de horário)', 'Pacotes de sessões com saldo na ficha da cliente', 'Mensagens automáticas: aniversário, retorno de quem sumiu e avaliação no Google', 'Sua frase de oferta dentro das mensagens automáticas', 'Cancelamento e reagendamento pelo WhatsApp e pelo site', 'Comanda digital e caixa do dia', 'Mensalidades recorrentes das clientes', 'Horários de pico para montar promoções', 'Até 3 profissionais, cada um com sua agenda'],
    destaque: true,
  },
  {
    nome: 'Completo',
    preco: '49,00',
    resumo: 'Para negócios com equipe e controle total.',
    itens: ['Tudo do plano Intermediário', 'Profissionais ilimitados, cada um com sua agenda', 'Lista de espera: cancelou, a vaga é oferecida pelo WhatsApp para quem espera', 'Comissões por profissional e financeiro separado por profissional', 'Acesso individual para cada profissional, só com as abas que você liberar', 'Vale-presente com saldo'],
    destaque: false,
  },
];

const perguntas = [
  {
    pergunta: 'Serve só para salão de beleza?',
    resposta: 'Não. O PlinWeb funciona para qualquer negócio que trabalha com horário marcado: salão de beleza, barbearia, manicure, pedicure, cílios, sobrancelhas, maquiagem, massagem, pilates, quiropraxia, estética, clínicas e consultórios — e também professores particulares, escolas de música e cursinhos, com turmas, pacotes de aulas e mensalidade cobrada no WhatsApp. Você cadastra seus serviços, preços e tempos do seu jeito.',
  },
  {
    pergunta: 'O cliente precisa baixar aplicativo ou criar senha para agendar?',
    resposta: 'Não. Ele abre o link do seu negócio no navegador do celular, informa nome e telefone e agenda. Sem aplicativo, sem cadastro e sem senha.',
  },
  {
    pergunta: 'Como funciona o agendamento pelo WhatsApp?',
    resposta: 'Quando o cliente chama seu negócio no WhatsApp, ele recebe a resposta com o link de agendamento. Depois de agendar, a confirmação chega no WhatsApp dele, enviada pelo número do seu próprio negócio. Nos planos Intermediário e Completo, ele também recebe lembretes antes do horário.',
  },
  {
    pergunta: 'Posso testar antes de pagar?',
    resposta: 'Pode. Você começa com até 2 meses grátis para usar com seus clientes de verdade — 2 meses nos planos Intermediário e Completo com site e atendente IA (a IA é paga desde o primeiro mês; o plano e o site é que são grátis), 1 mês nos demais — e só paga se fizer sentido para o seu negócio. Sem cartão de crédito.',
  },
  {
    pergunta: 'Como recebo os pagamentos dos clientes?',
    resposta: 'O sistema gera um Pix com o valor exato do serviço, direto para a sua chave Pix. O cliente pode pagar um atendimento ou vários juntos em um único Pix. Você confirma o recebimento marcando como pago na agenda.',
  },
  {
    pergunta: 'Como funciona o sinal via Pix?',
    resposta: 'Nos planos Intermediário e Completo, você pode cobrar um sinal (valor fixo ou porcentagem do serviço) para segurar o horário. A cliente paga o Pix na tela de agendamento e a confirmação é automática — sem você conferir comprovante. Se não pagar no prazo, o horário libera sozinho e pode ir para a lista de espera. Cancelando com antecedência, o sinal volta para a cliente automaticamente.',
  },
  {
    pergunta: 'Dá para vender pacotes de sessões?',
    resposta: 'Dá, nos planos Intermediário e Completo. Você cria o pacote (por exemplo, 10 sessões de massagem por R$ 450), vende na ficha da cliente e o saldo fica guardado. A cada atendimento, um toque abate uma sessão — e se a cliente cancelar, a sessão volta para o saldo.',
  },
  {
    pergunta: 'Preciso trocar meu número de WhatsApp?',
    resposta: 'Não. As confirmações e lembretes saem do número que seu negócio já usa com os clientes, conectado ao sistema. Você continua atendendo normalmente pelo seu WhatsApp.',
  },
];

export default function Landing() {
  return (
    <div className="landing">
      <header className="landing-topo">
        <a className="landing-logo" href="/"><img src="https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796675331297-5cf89d73.png" alt="PlinWeb" /></a>
        <nav className="landing-nav">
          <a href="#para-quem">Para quem é</a>
          <a href="#beneficios">Benefícios</a>
          <a href="#como-funciona">Como funciona</a>
          <a href="#planos">Planos</a>
          <a href="#perguntas">Perguntas</a>
        </nav>
        <a className="btn" href={linkWhats('Olá! Quero conhecer o PlinWeb.')} target="_blank" rel="noreferrer">Falar no WhatsApp</a>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-hero-texto">
            <p className="landing-selo">Agendamento online para quem trabalha com horário marcado</p>
            <h1>Sua agenda cheia, <span className="lp-gradiente">sem parar de atender</span> para responder o WhatsApp</h1>
            <p className="landing-sub">
              Com o PlinWeb, seu cliente agenda sozinho pelo link do seu negócio, recebe a confirmação no WhatsApp
              e você acompanha tudo em uma agenda organizada, com financeiro e Pix com valor exato.
            </p>
            <div className="landing-ctas">
              <a className="btn btn-grande" href="/cadastro">Cadastrar minha empresa</a>
              <a className="btn btn-secundario btn-grande" href={linkWhats('Olá! Quero testar o PlinWeb no meu negócio.')} target="_blank" rel="noreferrer">Falar no WhatsApp</a>
            </div>
            <p className="landing-nota">Até 2 meses grátis para testar, sem cartão de crédito. Planos a partir de R$ 19,90/mês.</p>
            <div className="landing-numeros">
              <div><strong>1 min</strong><span>para o cliente agendar</span></div>
              <div><strong>24h</strong><span>sua agenda aberta</span></div>
              <div><strong>R$ 19,90</strong><span>plano inicial por mês</span></div>
            </div>
          </div>
          <div className="lp-hero-visual" aria-hidden="true">
            <div className="lp-fone">
              <div className="lp-fone-topo"><span className="lp-avatar">S</span><div><strong>Studio Bella</strong><small>online agora</small></div></div>
              <p className="lp-balao">Oi! Quero marcar um horário 🙏</p>
              <p className="lp-balao lp-balao-meu">Olá! Agende pelo nosso site: pw.tec.br/studio-bella</p>
              <p className="lp-balao lp-balao-meu">✓ Corte com Maria, sábado às 10h. Toque para confirmar sua presença.</p>
              <div className="lp-botoes-fone"><span>Confirmar presença</span><span>Preciso cancelar</span></div>
            </div>
            <div className="lp-cartao-flutuante lp-flutua-1"><strong>✓ Presença confirmada</strong><span>Juliana · sábado 10:00</span></div>
            <div className="lp-cartao-flutuante lp-flutua-2"><strong>Pix recebido</strong><span>R$ 60,00 · Corte feminino</span></div>
          </div>
        </section>

        <section className="landing-secao" id="para-quem">
          <p className="landing-eyebrow">Para quem é</p>
          <h2>Feito para todo negócio que vive de horário marcado</h2>
          <p className="landing-secao-sub">Se o seu trabalho depende de agenda, o PlinWeb organiza. Você cadastra seus serviços, tempos e preços do seu jeito.</p>
          <div className="lp-segmentos">
            {segmentos.map((s) => (
              <div className="lp-segmento" key={s.nome}><span className="lp-segmento-icone">{s.icone}</span><strong>{s.nome}</strong></div>
            ))}
          </div>
        </section>

        <section className="landing-secao" id="beneficios">
          <p className="landing-eyebrow">Benefícios</p>
          <h2>Agendamento online que trabalha por você</h2>
          <p className="landing-secao-sub">Tudo o que um negócio pequeno precisa para organizar a agenda, reduzir faltas e enxergar o dinheiro, sem sistema complicado e sem mensalidade cara.</p>
          <div className="landing-grade">
            {beneficios.map((b) => (
              <article className="landing-card" key={b.titulo}>
                <h3>{b.titulo}</h3>
                <p>{b.texto}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="lp-faixa" id="como-funciona">
          <div className="lp-faixa-interno">
            <p className="landing-eyebrow lp-eyebrow-claro">Passo a passo</p>
            <h2>Como funciona</h2>
            <div className="landing-grade landing-grade-3">
              {passos.map((p, i) => (
                <article className="lp-passo" key={p.titulo}>
                  <span className="landing-numero">{i + 1}</span>
                  <h3>{p.titulo}</h3>
                  <p>{p.texto}</p>
                </article>
              ))}
            </div>
            <div className="lp-agenda-demo" aria-hidden="true">
              <strong>Agenda de sábado</strong>
              <div><span>09:00</span> Escova — Ana</div>
              <div><span>10:00</span> Corte feminino — Juliana <em>✓ confirmada</em></div>
              <div><span>11:30</span> Manicure — Carla</div>
              <div><span>14:00</span> Coloração — Beatriz</div>
            </div>
          </div>
        </section>

        <section className="landing-secao" id="planos">
          <p className="landing-eyebrow">Planos</p>
          <h2>Planos simples, sem surpresa</h2>
          <p className="landing-secao-sub">Mensalidade fixa, sem taxa sobre seus atendimentos e sem fidelidade. Comece com até 2 meses grátis — Intermediário ou Completo com site e atendente IA ganham 2 meses de plano e site — e escolha o plano do tamanho do seu negócio.</p>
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
            <h3>Adicional: site do seu negócio por R$ 9,90/mês</h3>
            <p>Em qualquer plano, seu negócio ganha uma página completa: foto de capa, sobre o negócio, serviços com preços, equipe, fotos do seu trabalho, mapa e botão de agendar. Você edita textos e fotos direto no painel, sem precisar de programador. Perfeito para a bio do Instagram e para aparecer nas buscas do Google. Escolha o visual que combina com o seu negócio:</p>
            <div className="lp-temas">
              <figure className="lp-tema">
                <img src="https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796676235632-8b0b3811.jpg" alt="Tema Elegante do site PlinWeb" loading="lazy" />
                <figcaption><strong>Elegante</strong><span>Clássico e sofisticado</span></figcaption>
              </figure>
              <figure className="lp-tema">
                <img src="https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796676237592-4fd2558e.jpg" alt="Tema Minimalista do site PlinWeb" loading="lazy" />
                <figcaption><strong>Minimalista</strong><span>Leve, claro e direto</span></figcaption>
              </figure>
              <figure className="lp-tema">
                <img src="https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796676239578-32936864.jpg" alt="Tema Preto moderno do site PlinWeb" loading="lazy" />
                <figcaption><strong>Preto moderno</strong><span>Escuro e marcante</span></figcaption>
              </figure>
            </div>
            <div className="lp-dominio">
              <p><strong>Por R$ 9,90/mês</strong>, seu site fica no endereço <strong>pw.tec.br/seu-negocio/site</strong>, pronto para usar.</p>
              <p>Quer o seu próprio domínio, tipo <strong>www.seusalao.com.br</strong>? A gente registra e configura para você por <strong>+R$ 40,00/ano</strong> — o site continua o mesmo, só muda o endereço. E se você já tem um domínio, a gente aponta para o seu site <strong>sem custo adicional</strong>.</p>
            </div>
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

        <section className="landing-secao" id="equipe">
          <p className="landing-eyebrow">Quem faz a PlinWeb</p>
          <h2>Gente de verdade, aqui da região</h2>
          <div className="landing-equipe">
            <div className="landing-pessoa">
              <img src="https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796721283196-d5dcf36c.jpg" alt="Michele, CEO e Finanças da PlinWeb" loading="lazy" />
              <strong>Michele Thais Bohlke</strong>
              <span>CEO e Finanças</span>
              <p>Cuida da empresa e das contas, para o sistema continuar simples e com preço justo.</p>
            </div>
            <div className="landing-pessoa">
              <img src="https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796721281190-f3b69049.jpg" alt="Christopher, técnico geral da PlinWeb" loading="lazy" />
              <strong>Christopher Feilstrecker da Silva</strong>
              <span>Técnico geral</span>
              <p>Constrói o sistema e atende você quando precisa de ajuda de verdade, sem robô enrolando.</p>
            </div>
            <div className="landing-pessoa">
              <img src="https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796721289946-21ccee66.jpg" alt="Lia, atendimento virtual da PlinWeb" loading="lazy" />
              <strong>Lia Hoffmann</strong>
              <span>Atendimento virtual</span>
              <p>Responde suas dúvidas no WhatsApp a qualquer hora e chama o Christopher quando é preciso.</p>
            </div>
          </div>
        </section>

        <section className="landing-secao landing-final">
          <h2>Pronto para organizar a agenda do seu negócio?</h2>
          <p>Cadastre sua empresa em poucos minutos e já comece a receber agendamentos com o seu link próprio.</p>
          <div className="landing-ctas">
            <a className="btn btn-grande" href="/cadastro">Cadastrar minha empresa</a>
            <a className="btn btn-secundario btn-grande" href="/studio-bella">Testar como cliente</a>
          </div>
        </section>
      </main>

      <footer className="landing-rodape">
        <p><strong>PlinWeb</strong> — sistema de agendamento online para negócios que trabalham com horário marcado.</p>
        <p>Contato: <a href={linkWhats('Olá! Vim pelo site do PlinWeb.')} target="_blank" rel="noreferrer">WhatsApp (51) 98947-7910</a> · <a href={`mailto:${EMAIL}`}>{EMAIL}</a> · <a href={INSTAGRAM} target="_blank" rel="noreferrer">Instagram</a> · <a href={FACEBOOK} target="_blank" rel="noreferrer">Facebook</a> · <a href="/tutoriais">Tutoriais</a> · <a href="/representantes">Seja representante</a></p>
        <p className="muted">Plin Web · pw.tec.br</p>
      </footer>

      <a className="landing-whats-fixo" href={linkWhats('Olá! Quero conhecer o PlinWeb.')} target="_blank" rel="noreferrer" aria-label="Falar no WhatsApp">
        <svg viewBox="0 0 32 32" width="28" height="28" fill="currentColor" aria-hidden="true"><path d="M16 3C9.4 3 4 8.3 4 14.9c0 2.6.8 5 2.3 7.1L4 29l7.2-2.2c1.5.8 3.1 1.2 4.8 1.2 6.6 0 12-5.3 12-11.9C28 8.3 22.6 3 16 3zm5.9 16.9c-.2.7-1.5 1.4-2.1 1.4-.5.1-1.2.2-3.9-.8-3.3-1.3-5.4-4.7-5.6-4.9-.2-.2-1.3-1.8-1.3-3.4s.8-2.4 1.1-2.7c.3-.3.6-.4.8-.4h.6c.2 0 .4 0 .7.5.3.6.9 2.2 1 2.4.1.2.1.4 0 .7-.1.2-.2.4-.3.6-.2.2-.3.4-.5.6-.2.2-.3.4-.1.7.2.3.8 1.3 1.7 2.1 1.2 1.1 2.2 1.4 2.5 1.6.3.2.5.1.7-.1.2-.2.7-.9.9-1.2.2-.3.4-.2.7-.1.3.1 1.9.9 2.2 1.1.3.2.5.2.6.4 0 .1 0 .8-.2 1.5z"/></svg>
      </a>
    </div>
  );
}
