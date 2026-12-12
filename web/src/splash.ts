// Splash da PlinWeb (index.html): mascara a troca de cores enquanto a
// empresa carrega. Chamar quando as cores/logo da empresa ja estao na tela.
export function esconderSplash() {
  const w = window as unknown as { __plinwebSplashPronto?: () => void };
  w.__plinwebSplashPronto?.();
}

const CAMADAS = [
  '1797052830311-8ad6bec1.png|splash-orbita',
  '1797052828140-53098c82.png|splash-anel',
  '1797052826323-64e6fbbe.png|splash-p',
];
const BASE = 'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/e416e670-333e-41b7-bf0b-ede81345ade4/';

// Mostra a splash de novo (ex.: logo apos o login, enquanto a pagina da
// empresa carrega) para nunca aparecer o roxo padrao antes das cores dela.
export function mostrarSplash() {
  if (document.getElementById('splash-plinweb')) return;
  const el = document.createElement('div');
  el.id = 'splash-plinweb';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<div class="splash-logo-3d">${CAMADAS.map((c) => {
    const [arquivo, classe] = c.split('|');
    return `<img class="splash-camada ${classe}" src="${BASE}${arquivo}" alt="" />`;
  }).join('')}</div><div class="splash-loading"><span></span><span></span><span></span></div>`;
  document.body.appendChild(el);
  const w = window as unknown as { __plinwebSplashPronto?: () => void };
  w.__plinwebSplashPronto = () => {
    const atual = document.getElementById('splash-plinweb');
    if (!atual) return;
    atual.classList.add('splash-sair');
    setTimeout(() => atual.remove(), 500);
  };
  setTimeout(() => w.__plinwebSplashPronto?.(), 6000);
}
