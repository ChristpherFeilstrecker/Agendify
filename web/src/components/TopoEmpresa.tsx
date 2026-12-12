import { lerBrandingCache, lerCacheAba, type Empresa } from '../api';

// Barra do topo das abas do cliente: logo + nome da empresa + texto da aba,
// igual na aba Agendar. Le do cache para aparecer instantaneo.
export default function TopoEmpresa({ slug, subtitulo }: { slug: string; subtitulo: string }) {
  const branding = lerBrandingCache(slug);
  const empresa = lerCacheAba<{ empresa: Empresa }>(slug, 'agendar')?.empresa;
  const nome = empresa?.nome_exibicao ?? branding?.nome_exibicao;
  const imagem = empresa?.imagem_url ?? branding?.imagem_url;
  if (!nome) return null;
  return (
    <div className="topo">
      {imagem && <img src={imagem} alt={nome} />}
      <div>
        <h1 style={{ margin: 0 }}>{nome}</h1>
        <p className="muted">{subtitulo}</p>
      </div>
    </div>
  );
}
