import { Link } from 'react-router-dom';

const WHATSAPP = '5551994854143';
const linkWhats = (texto: string) => `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(texto)}`;

const EXEMPLOS = [
  { plano: 'Básico', mensalidade: 'R$ 19,90', inteiras: 'R$ 39,80', ano1: 'R$ 3,98/mês', sempre: 'R$ 1,99/mês' },
  { plano: 'Intermediário', mensalidade: 'R$ 29,90', inteiras: 'R$ 59,80', ano1: 'R$ 5,98/mês', sempre: 'R$ 2,99/mês' },
  { plano: 'Intermediário + site', mensalidade: 'R$ 39,80', inteiras: 'R$ 79,60', ano1: 'R$ 7,96/mês', sempre: 'R$ 3,98/mês' },
  { plano: 'Completo + site + IA', mensalidade: 'R$ 108,80', inteiras: 'R$ 217,60', ano1: 'R$ 21,76/mês', sempre: 'R$ 10,88/mês' },
];

const CARTEIRAS = [
  { clientes: 10, ano1: 'R$ 62/mês', sempre: 'R$ 31/mês' },
  { clientes: 30, ano1: 'R$ 186/mês', sempre: 'R$ 93/mês' },
  { clientes: 50, ano1: 'R$ 310/mês', sempre: 'R$ 155/mês' },
];

export default function Representantes() {
  return (
    <div className="landing">
      <header className="landing-nav">
        <span className="landing-logo">PlinWeb</span>
        <a className="btn" href={linkWhats('Olá! Quero ser representante da PlinWeb.')} target="_blank" rel="noreferrer">
          Quero ser representante
        </a>
      </header>

      <section className="landing-secao">
        <p className="landing-eyebrow">Programa de representantes</p>
        <h1>Venda a PlinWeb e ganhe comissão todo mês, para sempre</h1>
        <p className="landing-secao-sub">
          A PlinWeb é o sistema de agendamento pelo WhatsApp para salões, barbearias, academias e negócios com hora marcada.
          Como representante, você cadastra o cliente pelo seu link, ele começa a usar com meses grátis — e quando ele paga,
          você ganha. Sem teto de clientes, sem prazo para acabar: enquanto o cliente pagar, você recebe.
        </p>
        <div className="landing-ctas">
          <a className="btn btn-grande" href={linkWhats('Olá! Quero ser representante da PlinWeb.')} target="_blank" rel="noreferrer">
            Falar no WhatsApp
          </a>
          <Link className="btn btn-secundario btn-grande" to="/">
            Conhecer o sistema
          </Link>
        </div>
      </section>

      <section className="landing-secao">
        <h2>Como funciona</h2>
        <div className="landing-grade landing-grade-3">
          <div className="landing-card">
            <span className="landing-numero">1</span>
            <h3>Você ganha seu link</h3>
            <p>Ao entrar no programa, você recebe um link só seu (pw.tec.br/seu-nome/cadastro) e um painel para acompanhar suas vendas e comissões.</p>
          </div>
          <div className="landing-card">
            <span className="landing-numero">2</span>
            <h3>Você cadastra o cliente</h3>
            <p>Na visita, você faz o cadastro pelo cliente em poucos minutos e escolhe a cortesia: 1 mês grátis, ou 2 meses quando o cliente pega Intermediário ou Completo com o site.</p>
          </div>
          <div className="landing-card">
            <span className="landing-numero">3</span>
            <h3>Você ganha todo mês</h3>
            <p>Quando o cliente paga a mensalidade, sua comissão nasce. O pagamento é via Pix, e no seu painel você vê cada cliente e cada comissão.</p>
          </div>
        </div>
      </section>

      <section className="landing-secao">
        <h2>Quanto você ganha</h2>
        <p className="landing-secao-sub">
          Com 1 mês de cortesia, você ganha as <strong>2 primeiras mensalidades inteiras</strong>. Com 2 meses, ganha a primeira inteira.
          Depois: <strong>20% por 12 meses</strong> e <strong>10% para sempre</strong>, sobre plano + site + IA. A comissão só nasce com a
          mensalidade paga — se o cliente atrasar, ela pausa; se cancelar, encerra.
        </p>
        <div className="landing-grade">
          {EXEMPLOS.map((e) => (
            <div key={e.plano} className="landing-card">
              <h3>{e.plano}</h3>
              <p className="landing-preco">{e.mensalidade}<span>/mês</span></p>
              <p>Primeiras mensalidades (1 mês de cortesia): <strong>{e.inteiras}</strong></p>
              <p>Depois, por 12 meses: <strong>{e.ano1}</strong></p>
              <p>Para sempre: <strong>{e.sempre}</strong></p>
            </div>
          ))}
        </div>
        <h3 style={{ marginTop: 28 }}>E com uma carteira de clientes?</h3>
        <p className="landing-secao-sub">Na média dos planos (cerca de R$ 31/mês por cliente), sua comissão mensal fica assim:</p>
        <div className="landing-numeros">
          {CARTEIRAS.map((c) => (
            <div key={c.clientes} className="landing-card">
              <span className="landing-numero">{c.clientes} clientes</span>
              <p>1º ano de cada cliente: <strong>{c.ano1}</strong></p>
              <p>Depois, para sempre: <strong>{c.sempre}</strong></p>
            </div>
          ))}
        </div>
        <p className="landing-nota">
          Fora as mensalidades inteiras de cada venda nova. Quem já visita salões toda semana — representante de cosméticos,
          distribuidora, contador — adiciona a PlinWeb na visita que já faz e constrói uma renda que cresce a cada cliente.
        </p>
      </section>

      <section className="landing-secao">
        <h2>O que você vende</h2>
        <div className="landing-grade landing-grade-3">
          <div className="landing-card">
            <h3>Básico · R$ 19,90/mês</h3>
            <p>Agendamento pelo link, confirmação no WhatsApp, ficha da cliente e retorno recorrente.</p>
          </div>
          <div className="landing-card">
            <h3>Intermediário · R$ 29,90/mês</h3>
            <p>Lembretes automáticos, financeiro, sinal via Pix, pacotes, comanda e mensagens automáticas.</p>
          </div>
          <div className="landing-card">
            <h3>Completo · R$ 49,00/mês</h3>
            <p>Tudo do Intermediário, várias profissionais, lista de espera, comissões e estoque.</p>
          </div>
        </div>
        <p className="landing-nota">
          Site da empresa (+R$ 9,90/mês) e Atendente IA no WhatsApp (+R$ 49,90/mês) entram na sua comissão.
          O cliente testa grátis, sem cartão, e aprende com tutoriais curtos dentro do sistema — você não vira suporte.
        </p>
      </section>

      <section className="landing-secao landing-final">
        <h2>Quer entrar?</h2>
        <p className="landing-secao-sub">Chame no WhatsApp, conte por onde você já vende e receba seu link de representante.</p>
        <div className="landing-ctas">
          <a className="btn btn-grande" href={linkWhats('Olá! Quero ser representante da PlinWeb.')} target="_blank" rel="noreferrer">
            Quero ser representante
          </a>
        </div>
      </section>

      <footer className="landing-rodape">
        <p>PlinWeb · Rolante/RS · <Link to="/">Conhecer o sistema</Link></p>
      </footer>
    </div>
  );
}
