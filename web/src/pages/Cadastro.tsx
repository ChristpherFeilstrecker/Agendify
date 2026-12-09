import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, mascaraTelefone } from '../api';
import CampoSenha from '../components/CampoSenha';

const PLANOS = [
  { id: 'basico', nome: 'Básico', preco: 'R$ 19,90/mês', descricao: 'Agendamento, confirmação no WhatsApp, ficha da cliente e retorno recorrente' },
  { id: 'intermediario', nome: 'Intermediário', preco: 'R$ 29,90/mês', descricao: 'Lembretes, financeiro, sinal via Pix, pacotes e mensagens automáticas' },
  { id: 'completo', nome: 'Completo', preco: 'R$ 49,00/mês', descricao: 'Tudo do Intermediário + várias profissionais, lista de espera e comissões' },
] as const;

function slugDoNome(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

interface Resultado {
  slug: string;
  usuario: string;
  senha: string;
  site: boolean;
  mesesGratis: number;
}

export default function Cadastro() {
  const [params] = useSearchParams();
  const planoInicial = PLANOS.some((p) => p.id === params.get('plano')) ? (params.get('plano') as string) : 'intermediario';
  const [nome, setNome] = useState('');
  const [endereco, setEndereco] = useState('');
  const [enderecoEditado, setEnderecoEditado] = useState(false);
  const [whatsapp, setWhatsapp] = useState('');
  const [plano, setPlano] = useState(planoInicial);
  const [site, setSite] = useState(false);
  const [ia, setIa] = useState(false);
  const [dominioOpcao, setDominioOpcao] = useState<'nenhum' | 'plinweb' | 'proprio'>('nenhum');
  const [dominioNome, setDominioNome] = useState('');
  const [temaSite, setTemaSite] = useState<'a' | 'c' | 'd' | 'e'>('a');
  const [usuario, setUsuario] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [copiado, setCopiado] = useState('');

  const slugFinal = useMemo(() => slugDoNome(enderecoEditado ? endereco : nome), [endereco, enderecoEditado, nome]);
  const senhasConferem = confirmar.length > 0 && senha === confirmar;
  // Até 2 meses grátis: o segundo mês é para Intermediário ou Completo com site.
  const mesesGratis = plano !== 'basico' && site && ia ? 2 : 1;

  async function cadastrar(ev: React.FormEvent) {
    ev.preventDefault();
    setErro('');
    if (!senhasConferem) {
      setErro('As senhas não conferem.');
      return;
    }
    setEnviando(true);
    try {
      const r = await api<{ empresa: { slug: string }; master: { nome_usuario: string } }>('/api/cadastro', {
        method: 'POST',
        body: JSON.stringify({
          nome_exibicao: nome,
          slug: slugFinal,
          plano,
          whatsapp_telefone: whatsapp,
          site_adicional: site,
          atendente_ia: plano !== 'basico' && ia,
          ...(site && dominioOpcao !== 'nenhum' && dominioNome.trim() ? { dominio_tipo: dominioOpcao, dominio: dominioNome.trim().toLowerCase() } : {}),
          tema_site: temaSite,
          master: { nome_usuario: usuario, email, senha },
        }),
      });
      setResultado({ slug: r.empresa.slug, usuario: r.master.nome_usuario, senha, site, mesesGratis });
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  function copiar(texto: string, id: string) {
    void navigator.clipboard.writeText(texto).then(() => {
      setCopiado(id);
      setTimeout(() => setCopiado((atual) => (atual === id ? '' : atual)), 2500);
    });
  }

  if (resultado) {
    const origem = window.location.origin;
    const linkAdmin = `${origem}/admin/${resultado.slug}`;
    const linkClientes = `${origem}/${resultado.slug}`;
    const linkSite = `${origem}/${resultado.slug}/site`;
    return (
      <div className="container login-pagina">
        <div className="card login-card">
          <div className="login-topo">
            <span className="login-logo" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
            </span>
            <div>
              <h1>Empresa cadastrada!</h1>
              <p>Você tem {resultado.mesesGratis} {resultado.mesesGratis === 1 ? 'mês' : 'meses'} de teste grátis.</p>
            </div>
          </div>
          <p>
            Acesse com o usuário <strong>{resultado.usuario}</strong> e a senha <strong>{resultado.senha}</strong>.
          </p>
          <p className="muted">Enviamos esses dados e links pro seu e-mail, pra você ter tudo salvo.</p>
          <div className="links-empresa">
            <div>
              <strong>Seu acesso de admin</strong>
              <p className="muted">É aqui que você cadastra profissionais, serviços e acompanha a agenda.</p>
              <div className="link-linha">
                <span><a href={linkAdmin} target="_blank" rel="noreferrer">{linkAdmin}</a></span>
                <button className="btn btn-secundario btn-copiar" onClick={() => copiar(linkAdmin, 'admin')}>{copiado === 'admin' ? 'Copiado!' : 'Copiar'}</button>
              </div>
            </div>
            <div>
              <strong>Link pros seus clientes</strong>
              <p className="muted">Esse é o link que você manda pras clientes agendarem o serviço.</p>
              <div className="link-linha">
                <span><a href={linkClientes} target="_blank" rel="noreferrer">{linkClientes}</a></span>
                <button className="btn btn-secundario btn-copiar" onClick={() => copiar(linkClientes, 'clientes')}>{copiado === 'clientes' ? 'Copiado!' : 'Copiar'}</button>
              </div>
            </div>
            {resultado.site && (
              <div>
                <strong>Site do seu salão</strong>
                <p className="muted">Sua página com serviços, preços e botão de agendar. Você edita o conteúdo na aba Site do admin.</p>
                <div className="link-linha">
                  <span><a href={linkSite} target="_blank" rel="noreferrer">{linkSite}</a></span>
                  <button className="btn btn-secundario btn-copiar" onClick={() => copiar(linkSite, 'site')}>{copiado === 'site' ? 'Copiado!' : 'Copiar'}</button>
                </div>
              </div>
            )}
          </div>
          <p style={{ marginTop: 18 }}>
            <a className="btn" href={linkAdmin} target="_blank" rel="noreferrer">Entrar no meu admin</a>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="container login-pagina">
      <div className="card login-card">
        <div className="login-topo">
          <span className="login-logo" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>
          </span>
          <div>
            <h1>Cadastrar minha empresa</h1>
            <p>Até 2 meses de teste grátis, sem cartão.</p>
          </div>
        </div>
        <form onSubmit={cadastrar}>
          <label>Nome da empresa</label>
          <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Salão da Maria" required />
          <label>Endereço do seu link</label>
          <input
            value={enderecoEditado ? endereco : slugFinal}
            onChange={(e) => { setEndereco(e.target.value); setEnderecoEditado(true); }}
            placeholder="salao-da-maria"
            required
          />
          <p className="muted">Seu link de agendamento vai ser pw.tec.br/{slugFinal || 'sua-empresa'}</p>
          <label>WhatsApp da empresa</label>
          <input value={whatsapp} onChange={(e) => setWhatsapp(mascaraTelefone(e.target.value))} placeholder="(51) 99999-9999" inputMode="tel" required />
          <label>Plano</label>
          <select value={plano} onChange={(e) => setPlano(e.target.value)}>
            {PLANOS.map((p) => (
              <option key={p.id} value={p.id}>{p.nome} — {p.preco} · {p.descricao}</option>
            ))}
          </select>
          <label className="check-linha">
            <input type="checkbox" checked={site} onChange={(e) => setSite(e.target.checked)} />
            Quero também o site do meu salão (+R$ 9,90/mês, grátis no teste)
          </label>
          <label className="check-linha">
            <input type="checkbox" checked={ia} disabled={plano === 'basico'} onChange={(e) => setIa(e.target.checked)} />
            Quero o atendente IA no WhatsApp (+R$ 49,90/mês, pago desde o primeiro mês{plano === 'basico' ? '; disponível no Intermediário e no Completo' : ''})
          </label>
          {mesesGratis === 2 ? (
            <p className="ok">Você ganhou 2 meses grátis de plano + site: {plano === 'completo' ? 'Completo' : 'Intermediário'} + site + atendente IA.</p>
          ) : (
            <p className="muted">Seu teste: 1 mês grátis. Com Intermediário ou Completo + site + atendente IA, são 2 meses grátis de plano e site.</p>
          )}
          {site && (
            <>
              <label>Endereço do seu site (domínio)</label>
              <p className="muted">Domínio é o endereço do seu site na internet. Sem domínio próprio, seu site fica em pw.tec.br/{slugFinal || 'sua-empresa'}/site. Com domínio próprio, ele fica com o seu nome, ex.: salaodamaria.com.br — mais profissional para divulgar. Você pode contratar ou trocar depois, a qualquer momento.</p>
              <label className="check-linha">
                <input type="radio" name="dominio" checked={dominioOpcao === 'nenhum'} onChange={() => setDominioOpcao('nenhum')} />
                Sem domínio por enquanto (pw.tec.br/{slugFinal || 'sua-empresa'})
              </label>
              <label className="check-linha">
                <input type="radio" name="dominio" checked={dominioOpcao === 'plinweb'} onChange={() => setDominioOpcao('plinweb')} />
                Quero meu domínio próprio — a PlinWeb registra para mim (+R$ 40,00/ano, entra na mensalidade)
              </label>
              <label className="check-linha">
                <input type="radio" name="dominio" checked={dominioOpcao === 'proprio'} onChange={() => setDominioOpcao('proprio')} />
                Já tenho um domínio — a PlinWeb coloca meu site nele (sem custo)
              </label>
              {dominioOpcao !== 'nenhum' && (
                <>
                  <label>{dominioOpcao === 'plinweb' ? 'Domínio que você quer' : 'Seu domínio'}</label>
                  <input value={dominioNome} onChange={(e) => setDominioNome(e.target.value)} placeholder="Ex.: salaodamaria.com.br" required />
                </>
              )}
              <label>Modelo do site</label>
              <div className="temas-site">
                {([['a', 'Elegante', 'Foto grande, visual de revista'], ['c', 'Minimalista', 'Limpo e suave'], ['d', 'Preto moderno', 'Estilo barbearia atual'], ['e', 'Academia', 'Modalidades, horários e planos']] as const).map(([valor, nomeTema, desc]) => (
                  <button key={valor} type="button" className={`tema-site-opcao tema-${valor}${temaSite === valor ? ' selecionado' : ''}`} onClick={() => setTemaSite(valor)}>
                    <span className="tema-site-amostra" aria-hidden="true" />
                    <strong>{nomeTema}</strong>
                    <small>{desc}</small>
                  </button>
                ))}
              </div>
            </>
          )}
          <h3 style={{ marginTop: 20 }}>Seu acesso de admin</h3>
          <label>Nome de usuário</label>
          <input value={usuario} onChange={(e) => setUsuario(e.target.value)} placeholder="Ex.: maria" required />
          <label>E-mail</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@exemplo.com" required />
          <label>Senha</label>
          <CampoSenha value={senha} onChange={setSenha} required minLength={6} autoComplete="new-password" />
          <label>Confirmar senha</label>
          <CampoSenha value={confirmar} onChange={setConfirmar} required minLength={6} autoComplete="new-password" indicador={confirmar ? (senhasConferem ? 'ok' : 'erro') : null} />
          {confirmar && <p className={senhasConferem ? 'ok' : 'erro'}>{senhasConferem ? 'As senhas conferem' : 'As senhas não conferem'}</p>}
          {erro && <p className="erro">{erro}</p>}
          <button className="btn" type="submit" disabled={enviando || !senhasConferem}>
            {enviando ? <><span className="spinner" />Cadastrando…</> : 'Cadastrar empresa e iniciar teste grátis'}
          </button>
        </form>
        <p className="muted" style={{ marginTop: 16, textAlign: 'center' }}>
          Já tem cadastro? <Link to="/">Voltar para a página inicial</Link>
        </p>
      </div>
    </div>
  );
}
