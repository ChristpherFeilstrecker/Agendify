import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, mascaraTelefone } from '../api';
import CampoSenha from '../components/CampoSenha';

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
  const navigate = useNavigate();
  const [nome, setNome] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [email, setEmail] = useState('');
  const [cidade, setCidade] = useState('');
  const [pixChave, setPixChave] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [cadastrado, setCadastrado] = useState<{ codigo: string } | null>(null);

  async function cadastrar() {
    setErro('');
    setEnviando(true);
    try {
      const r = await api<{ token: string; representante: { codigo: string } }>('/api/representante/entrar', {
        method: 'POST',
        body: JSON.stringify({ nome, whatsapp, email: email || null, cidade: cidade || null, pix_chave: pixChave || null, senha }),
      });
      localStorage.setItem(`plinweb-rep-${r.representante.codigo}`, r.token);
      setCadastrado({ codigo: r.representante.codigo });
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível concluir o cadastro.');
    } finally {
      setEnviando(false);
    }
  }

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
          A PlinWeb atende três tipos de negócio: <strong>agendamento</strong> (salões, barbearias, estética e quem trabalha com hora marcada),
          <strong> turmas e mensalidades</strong> (academias, escolas e aulas em grupo) e <strong>venda de produtos</strong> (lojinhas e comércios).
          Como representante, você cadastra o cliente pelo seu link, ele começa a usar com meses grátis — e quando ele paga,
          você ganha. Não precisa ter experiência: se vender, ganha a comissão. Sem teto de clientes, sem prazo para acabar:
          enquanto o cliente pagar, você recebe.
        </p>
        <div className="landing-ctas">
          <a className="btn btn-grande" href="#cadastro">
            Fazer meu cadastro
          </a>
          <Link className="btn btn-secundario btn-grande" to="/tutoriais">
            Ver como o sistema funciona
          </Link>
        </div>
      </section>

      <section className="landing-secao">
        <h2>Os três tipos de negócio que você pode vender</h2>
        <div className="landing-grade landing-grade-3">
          <div className="landing-card">
            <h3>Agendamento</h3>
            <p>Salões, barbearias, manicures, estética, massagem e todo negócio com hora marcada: agenda pelo link, confirmação e lembretes no WhatsApp, financeiro e ficha da cliente.</p>
          </div>
          <div className="landing-card">
            <h3>Turmas e mensalidades</h3>
            <p>Academias, artes marciais, escolas e aulas em grupo: turmas com horários, chamada, mensalidades com Pix e lembrete automático de vencimento.</p>
          </div>
          <div className="landing-card">
            <h3>Venda de produtos</h3>
            <p>Lojinhas e comércios: cadastro de produtos, estoque, venda no balcão e pelo link, com Pix e crediário controlado no sistema.</p>
          </div>
        </div>
        <p className="landing-nota">
          Quer ver funcionando antes de vender? Os <Link to="/tutoriais">tutoriais em vídeo</Link> mostram cada parte do sistema em poucos minutos.
        </p>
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

      <section className="landing-secao landing-final" id="cadastro">
        <h2>Faça seu cadastro de representante</h2>
        <p className="landing-secao-sub">Leva um minuto. Ao concluir, você recebe seu link (pw.tec.br/seu-nome/cadastro) e entra no seu painel para cadastrar clientes e acompanhar suas vendas e comissões.</p>
        {cadastrado ? (
          <div className="card" style={{ maxWidth: 560, margin: '0 auto', textAlign: 'left' }}>
            <h3>Cadastro confirmado! 🎉</h3>
            <p>Guarda estes links — são as tuas ferramentas de venda:</p>
            <p><strong>Teu painel de vendas</strong> (cadastrar clientes e acompanhar comissões):<br />
              <a href={`https://pw.tec.br/${cadastrado.codigo}/cadastro`}>pw.tec.br/{cadastrado.codigo}/cadastro</a><br />
              <span className="muted">Login: teu código <strong>{cadastrado.codigo}</strong> e a senha que tu criaste.</span></p>
            <p><strong>Tutoriais em vídeo</strong> (pra ti aprender e pra mostrar aos clientes):<br />
              <a href="https://pw.tec.br/tutoriais">pw.tec.br/tutoriais</a></p>
            <p><strong>Demonstração Studio Bella</strong> (pra ver o sistema funcionando):<br />
              Página de agendamento: <a href="https://pw.tec.br/studio-bella">pw.tec.br/studio-bella</a><br />
              Painel de teste: <a href="https://pw.tec.br/admin/studio-bella">pw.tec.br/admin/studio-bella</a> — usuário <strong>admin</strong>, senha <strong>admin123</strong></p>
            <button className="btn btn-grande" style={{ width: '100%' }} onClick={() => navigate(`/${cadastrado.codigo}/cadastro`)}>
              Entrar no meu painel
            </button>
          </div>
        ) : (
        <div className="card" style={{ maxWidth: 480, margin: '0 auto', textAlign: 'left' }}>
          <label className="campo">
            <span>Seu nome</span>
            <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome completo" />
          </label>
          <label className="campo">
            <span>Seu WhatsApp</span>
            <input value={whatsapp} onChange={(e) => setWhatsapp(mascaraTelefone(e.target.value))} placeholder="(51) 99999-9999" inputMode="tel" />
          </label>
          <label className="campo">
            <span>Seu e-mail (para receber a confirmação com os links)</span>
            <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@email.com" inputMode="email" />
          </label>
          <label className="campo">
            <span>Sua cidade</span>
            <input value={cidade} onChange={(e) => setCidade(e.target.value)} placeholder="Cidade onde você vai vender" />
          </label>
          <label className="campo">
            <span>Chave Pix para receber as comissões (opcional)</span>
            <input value={pixChave} onChange={(e) => setPixChave(e.target.value)} placeholder="Pode informar depois no painel" />
          </label>
          <label className="campo">
            <span>Crie uma senha</span>
            <CampoSenha value={senha} onChange={setSenha} minLength={6} autoComplete="new-password" />
          </label>
          {erro && <p className="erro">{erro}</p>}
          <button className="btn btn-grande" style={{ width: '100%' }} disabled={enviando} onClick={() => void cadastrar()}>
            {enviando ? 'Cadastrando…' : 'Quero ser representante'}
          </button>
          <p className="landing-nota" style={{ textAlign: 'center' }}>
            Prefere falar antes? <a href={linkWhats('Olá! Quero ser representante da PlinWeb.')} target="_blank" rel="noreferrer">Chame no WhatsApp</a>.
          </p>
        </div>
        )}
      </section>

      <footer className="landing-rodape">
        <p>PlinWeb · Rolante/RS · <Link to="/">Conhecer o sistema</Link></p>
      </footer>
    </div>
  );
}
