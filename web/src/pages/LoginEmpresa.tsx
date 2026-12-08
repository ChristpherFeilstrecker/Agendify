import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, aplicarCores, chaveCliente, lerBrandingCache, mascaraTelefone, salvarBrandingCache, type Cliente, type Empresa } from '../api';

export default function LoginEmpresa() {
  const { empresa: slug = '' } = useParams();
  const navigate = useNavigate();
  const [busca] = useSearchParams();
  const servicoPre = busca.get('servico');
  const promocaoPre = busca.get('promocao');
  const cacheInicial = lerBrandingCache(slug);
  const [empresa, setEmpresa] = useState<Empresa | null>(
    cacheInicial ? ({ ...cacheInicial, bloqueada: false } as Empresa) : null,
  );
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(!cacheInicial);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    api<Empresa>(`/api/empresas/${slug}`)
      .then((e) => {
        setEmpresa(e);
        aplicarCores(e);
        salvarBrandingCache(slug, e);
        document.title = `${e.nome_exibicao} | Agendamento online`;
        try { localStorage.setItem(`plinweb-nome-${slug}`, e.nome_exibicao); } catch { /* ignore */ }
      })
      .catch((err: Error) => setErro(err.message))
      .finally(() => setCarregando(false));
  }, [slug]);

  async function entrar(ev: React.FormEvent) {
    ev.preventDefault();
    setErro('');
    setEnviando(true);
    try {
      const { cliente } = await api<{ cliente: Cliente }>(`/api/${slug}/login`, {
        method: 'POST',
        body: JSON.stringify({ nome, telefone }),
      });
      localStorage.setItem(chaveCliente(slug), JSON.stringify(cliente));
      const destino = new URLSearchParams();
      if (servicoPre) destino.set('servico', servicoPre);
      if (promocaoPre) destino.set('promocao', promocaoPre);
      navigate(`/servicos/${slug}${destino.toString() ? `?${destino.toString()}` : ''}`);
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  if (carregando) return <div className="container login-pagina"><div className="card login-card carregando-card"><span className="spinner" /><p>Carregando…</p></div></div>;
  if (!empresa) return <div className="container"><div className="card"><h1>PlinWeb</h1><p className="erro">{erro || 'Empresa não encontrada. Confira o link.'}</p></div></div>;

  return (
    <div className="container login-pagina" style={{ '--cor-primaria': empresa.cor_primaria || '#7C3AED', '--cor-secundaria': empresa.cor_secundaria || '#6D28D9' } as React.CSSProperties}>
      <div className="card login-card">
        <div className="login-topo">
          {empresa.imagem_url ? <img src={empresa.imagem_url} alt={empresa.nome_exibicao} /> : (
            <span className="login-logo" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>
            </span>
          )}
          <div>
            <h1>{empresa.nome_exibicao}</h1>
            <p>Agende seu horário em menos de um minuto.</p>
          </div>
        </div>
        {empresa.bloqueada ? (
          <>
            <h2>Agendamento temporariamente indisponível</h2>
            <p>O agendamento online do {empresa.nome_exibicao} está pausado no momento. Fale com o salão pelo WhatsApp para marcar seu horário.</p>
            {empresa.whatsapp_telefone && (
              <p>
                <a className="btn" href={`https://wa.me/${empresa.whatsapp_telefone}`} target="_blank" rel="noreferrer">Chamar no WhatsApp</a>
              </p>
            )}
            <p className="muted" style={{ marginTop: 16 }}>
              Já agendou antes? <Link to={`/meus-agendamentos/${slug}`}>Ver meus agendamentos</Link>
            </p>
          </>
        ) : (
          <>
        <h2>Entrar</h2>
        <p className="muted">Só nome e telefone, sem senha. Na primeira vez a gente cria seu cadastro automaticamente.</p>
        <form onSubmit={entrar}>
          <label htmlFor="nome">Nome</label>
          <input id="nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Seu nome" required />
          <label htmlFor="telefone">Telefone</label>
          <input id="telefone" value={telefone} onChange={(e) => setTelefone(mascaraTelefone(e.target.value))} placeholder="(11) 99999-9999" inputMode="tel" required />
          {erro && <p className="erro">{erro}</p>}
          <button className="btn" type="submit" disabled={enviando}>{enviando ? <><span className="spinner" />Entrando…</> : 'Continuar'}</button>
        </form>
        <p className="muted" style={{ marginTop: 16 }}>
          Já agendou antes? <Link to={`/meus-agendamentos/${slug}`}>Ver meus agendamentos</Link>
        </p>
          </>
        )}
      </div>
    </div>
  );
}
