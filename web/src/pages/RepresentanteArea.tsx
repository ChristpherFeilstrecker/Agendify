import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, formatarPreco, mascaraTelefone } from '../api';
import CampoSenha from '../components/CampoSenha';

const PLANOS = [
  { id: 'basico', nome: 'Básico', preco: 19.9 },
  { id: 'intermediario', nome: 'Intermediário', preco: 29.9 },
  { id: 'completo', nome: 'Completo', preco: 49 },
] as const;

interface EmpresaRep {
  id: string;
  slug: string;
  nome_exibicao: string;
  plano: string;
  site_adicional: boolean;
  cortesia_meses: number;
  situacao: 'em_teste' | 'pagante' | 'atrasada';
  primeiro_mes_pago: string;
  base_mensal: number;
  comissao_mensal_prevista: number;
  total_ganho: number;
  total_a_receber: number;
}

interface Comissao {
  id: string;
  empresa_nome: string;
  competencia: string;
  tipo: 'inteira' | 'percentual';
  base: number;
  valor: number;
  status: 'prevista' | 'paga';
}

interface Painel {
  representante: { id: string; nome: string; codigo: string };
  empresas: EmpresaRep[];
  financeiro: { total_a_receber: number; total_recebido: number; comissoes: Comissao[] };
}

function mesRotulo(competencia: string): string {
  const [ano, mes] = competencia.split('-');
  const nomes = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  return `${nomes[Number(mes) - 1]}/${ano}`;
}

export default function RepresentanteArea() {
  const { codigo = '' } = useParams();
  const chaveToken = `plinweb-rep-${codigo}`;
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(chaveToken));
  const [senha, setSenha] = useState('');
  const [painel, setPainel] = useState<Painel | null>(null);
  const [aba, setAba] = useState<'cadastro' | 'acompanhamento' | 'financeiro'>('acompanhamento');
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);

  const [nome, setNome] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [plano, setPlano] = useState<'basico' | 'intermediario' | 'completo'>('intermediario');
  const [extras, setExtras] = useState<{ produtos: boolean; turmas: boolean }>({ produtos: false, turmas: false });
  const [site, setSite] = useState(false);
  const [temaSite, setTemaSite] = useState<'a' | 'c' | 'd' | 'e'>('a');
  const [cortesia, setCortesia] = useState<1 | 2>(1);
  const [usuario, setUsuario] = useState('');
  const [email, setEmail] = useState('');
  const [senhaCliente, setSenhaCliente] = useState('');
  const [criada, setCriada] = useState<{ slug: string; nome: string } | null>(null);

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      const dados = await api<Painel>('/api/representante/me', {}, token);
      setPainel(dados);
    } catch (e) {
      localStorage.removeItem(chaveToken);
      setToken(null);
      setErro(e instanceof Error ? e.message : 'Sessão expirada. Entre de novo.');
    }
  }, [token, chaveToken]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function entrar() {
    setCarregando(true);
    setErro('');
    try {
      const r = await api<{ token: string }>('/api/representante/login', {
        method: 'POST',
        body: JSON.stringify({ codigo, senha }),
      });
      localStorage.setItem(chaveToken, r.token);
      setToken(r.token);
      setSenha('');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível entrar.');
    } finally {
      setCarregando(false);
    }
  }

  async function cadastrarCliente() {
    setCarregando(true);
    setErro('');
    try {
      const r = await api<{ empresa: { slug: string; nome_exibicao: string } }>('/api/representante/cadastro', {
        method: 'POST',
        body: JSON.stringify({
          nome_exibicao: nome,
          plano,
          extras: plano === 'basico' ? {} : extras,
          whatsapp_telefone: whatsapp || null,
          cortesia_meses: cortesia,
          site_adicional: site,
          tema_site: site ? temaSite : undefined,
          master: { nome_usuario: usuario, email, senha: senhaCliente },
        }),
      }, token ?? undefined);
      setCriada({ slug: r.empresa.slug, nome: r.empresa.nome_exibicao });
      setNome('');
      setWhatsapp('');
      setUsuario('');
      setEmail('');
      setSenhaCliente('');
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível cadastrar.');
    } finally {
      setCarregando(false);
    }
  }

  if (!token) {
    return (
      <div className="container login-pagina">
        <div className="card login-card">
          <div className="login-topo">
            <div>
              <h1>Área do representante</h1>
              <p>Link de {codigo}. Entre com a sua senha para cadastrar clientes e acompanhar suas comissões.</p>
            </div>
          </div>
          {erro && <p className="erro">{erro}</p>}
          <label>Senha</label>
          <CampoSenha value={senha} onChange={setSenha} />
          <button className="btn" style={{ width: '100%', marginTop: 14 }} disabled={carregando || !senha} onClick={() => void entrar()}>
            {carregando ? 'Entrando…' : 'Entrar'}
          </button>
        </div>
      </div>
    );
  }

  const totalMensalPrevisto = (painel?.empresas ?? [])
    .filter((e) => e.situacao === 'pagante')
    .reduce((s, e) => s + e.comissao_mensal_prevista, 0);

  return (
    <div className="container master-container">
      <div className="master-topo">
        <div className="master-topo-info">
          <h1>Olá, {painel?.representante.nome ?? ''}</h1>
          <p className="muted">Seu link: pw.tec.br/{codigo}/cadastro · Comissão todo mês, para sempre</p>
        </div>
        <button
          className="btn btn-secundario master-sair"
          onClick={() => {
            localStorage.removeItem(chaveToken);
            setToken(null);
            setPainel(null);
          }}
        >
          Sair
        </button>
      </div>

      <div className="abas">
        <button className={aba === 'cadastro' ? 'ativa' : ''} onClick={() => setAba('cadastro')}>Cadastro</button>
        <button className={aba === 'acompanhamento' ? 'ativa' : ''} onClick={() => setAba('acompanhamento')}>Acompanhamento</button>
        <button className={aba === 'financeiro' ? 'ativa' : ''} onClick={() => setAba('financeiro')}>Financeiro</button>
      </div>

      {erro && <p className="erro">{erro}</p>}

      {aba === 'cadastro' && (
        <div className="card">
          <h2>Cadastrar cliente</h2>
          <p className="muted">
            Você faz o cadastro pelo cliente e a venda fica ligada a você. Com 1 mês de cortesia, você ganha o 2º e o 3º mês inteiros;
            com 2 meses, só o 3º. Depois: 20% por 12 meses e 10% para sempre.
          </p>
          {criada && (
            <p className="ok">
              {criada.nome} cadastrada! Link de agendamento: pw.tec.br/{criada.slug} · Painel: pw.tec.br/admin/{criada.slug}
            </p>
          )}
          <label>Nome da empresa</label>
          <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Salão da Maria" />
          <label>WhatsApp da empresa</label>
          <input value={whatsapp} onChange={(e) => setWhatsapp(mascaraTelefone(e.target.value))} placeholder="(51) 99999-9999" inputMode="tel" />
          <label>Plano</label>
          <select value={plano} onChange={(e) => setPlano(e.target.value as typeof plano)}>
            {PLANOS.map((p) => (
              <option key={p.id} value={p.id}>{p.nome} — {formatarPreco(p.preco)}/mês</option>
            ))}
          </select>
          {plano === 'basico' && <p className="muted">No Básico entra só o agendamento, sem serviços adicionais.</p>}
          {plano !== 'basico' && (
            <>
              <label>Serviço adicional (opcional)</label>
              <p className="muted">{plano === 'intermediario' ? 'No Intermediário, um serviço adicional além do agendamento:' : 'No Completo, pode ativar os dois:'} sem marcar nada, o cliente entra só com o agendamento e pode ativar depois pelo suporte.</p>
              <label className="check-linha">
                <input type="checkbox" checked={extras.turmas} onChange={(e) => setExtras(plano === 'intermediario' ? { produtos: false, turmas: e.target.checked } : { ...extras, turmas: e.target.checked })} />
                Turmas — aulas em turma, alunos e mensalidades
              </label>
              <label className="check-linha">
                <input type="checkbox" checked={extras.produtos} onChange={(e) => setExtras(plano === 'intermediario' ? { turmas: false, produtos: e.target.checked } : { ...extras, produtos: e.target.checked })} />
                Produtos — estoque e venda de produtos
              </label>
            </>
          )}
          <label className="check-linha">
            <input type="checkbox" checked={site} onChange={(e) => setSite(e.target.checked)} />
            Site da empresa (+ R$ 9,90/mês, entra na sua comissão)
          </label>
          {site && (
            <>
              <label>Modelo do site</label>
              <div className="temas-site">
                {([['a', 'Elegante'], ['c', 'Minimalista'], ['d', 'Preto moderno'], ['e', 'Academia']] as const).map(([valor, nomeTema]) => (
                  <button key={valor} type="button" className={`tema-site-opcao tema-${valor}${temaSite === valor ? ' selecionado' : ''}`} onClick={() => setTemaSite(valor)}>
                    <span className="tema-site-amostra" aria-hidden="true" />
                    <strong>{nomeTema}</strong>
                  </button>
                ))}
              </div>
            </>
          )}
          <label>Meses de cortesia (grátis para o cliente)</label>
          <select value={cortesia} onChange={(e) => setCortesia(Number(e.target.value) as 1 | 2)}>
            <option value={1}>1 mês — você ganha o 2º e o 3º inteiros</option>
            <option value={2} disabled={plano === 'basico' || !site}>2 meses — você ganha só o 3º inteiro{plano === 'basico' || !site ? ' (só com Intermediário/Completo + site)' : ''}</option>
          </select>
          {(plano === 'basico' || !site) && (
            <p className="muted">2 meses de cortesia só com Intermediário ou Completo + site. Neste cadastro, a cortesia é de 1 mês.</p>
          )}
          <h3 style={{ marginTop: 20 }}>Acesso do cliente ao painel</h3>
          <label>Usuário</label>
          <input value={usuario} onChange={(e) => setUsuario(e.target.value)} placeholder="Ex.: maria.silva" autoCapitalize="none" />
          <label>E-mail</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="cliente@email.com" autoCapitalize="none" />
          <label>Senha inicial</label>
          <CampoSenha value={senhaCliente} onChange={setSenhaCliente} />
          <button
            className="btn"
            style={{ width: '100%', marginTop: 16 }}
            disabled={carregando || nome.trim().length < 2 || usuario.trim().length < 3 || !email.includes('@') || senhaCliente.length < 6}
            onClick={() => void cadastrarCliente()}
          >
            {carregando ? 'Cadastrando…' : 'Cadastrar cliente'}
          </button>
        </div>
      )}

      {aba === 'acompanhamento' && (
        <div className="card">
          <h2>Suas empresas</h2>
          {(painel?.empresas ?? []).length === 0 && <p className="muted">Nenhuma empresa ainda. Cadastre seu primeiro cliente na aba Cadastro.</p>}
          {(painel?.empresas ?? []).map((e) => (
            <div key={e.id} className="linha">
              <span>
                <strong>{e.nome_exibicao}</strong>
                <br />
                <span className="muted">
                  {PLANOS.find((p) => p.id === e.plano)?.nome ?? e.plano}
                  {e.site_adicional ? ' + site' : ''} · mensalidade {formatarPreco(e.base_mensal)} · sua comissão {formatarPreco(e.comissao_mensal_prevista)}/mês
                  <br />
                  Já ganho: {formatarPreco(e.total_ganho)} · A receber: {formatarPreco(e.total_a_receber)}
                </span>
              </span>
              <span className={`selo-status ${e.situacao === 'pagante' ? 'selo-ok' : e.situacao === 'atrasada' ? 'selo-erro' : 'selo-teste'}`}>
                {e.situacao === 'em_teste' ? `Em teste até ${mesRotulo(e.primeiro_mes_pago)}` : e.situacao === 'pagante' ? 'Pagante' : 'Atrasada'}
              </span>
            </div>
          ))}
        </div>
      )}

      {aba === 'financeiro' && painel && (
        <div className="card">
          <h2>Financeiro</h2>
          <div className="grade-campos grade-2">
            <div>
              <span className="muted">A receber</span>
              <br />
              <strong>{formatarPreco(painel.financeiro.total_a_receber)}</strong>
            </div>
            <div>
              <span className="muted">Já recebido</span>
              <br />
              <strong>{formatarPreco(painel.financeiro.total_recebido)}</strong>
            </div>
            <div>
              <span className="muted">Comissão mensal prevista</span>
              <br />
              <strong>{formatarPreco(totalMensalPrevisto)}/mês</strong>
            </div>
          </div>
          <p className="muted">A comissão nasce quando a mensalidade do cliente é confirmada como paga. O pagamento é feito via Pix pela PlinWeb.</p>
          {painel.financeiro.comissoes.map((c) => (
            <div key={c.id} className="linha">
              <span>
                <strong>{c.empresa_nome}</strong>
                <br />
                <span className="muted">{mesRotulo(c.competencia)} · {c.tipo === 'inteira' ? 'mês inteiro' : `${Math.round((c.valor / c.base) * 100)}%`} de {formatarPreco(c.base)}</span>
              </span>
              <span className={`selo-status ${c.status === 'paga' ? 'selo-ok' : 'selo-teste'}`}>
                {formatarPreco(c.valor)} · {c.status === 'paga' ? 'paga' : 'a receber'}
              </span>
            </div>
          ))}
          {painel.financeiro.comissoes.length === 0 && <p className="muted">Nenhuma comissão ainda — elas aparecem quando seus clientes começarem a pagar.</p>}
        </div>
      )}
    </div>
  );
}
