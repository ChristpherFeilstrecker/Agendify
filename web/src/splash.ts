// Splash da PlinWeb (index.html): mascara a troca de cores enquanto a
// empresa carrega. Chamar quando as cores/logo da empresa ja estao na tela.
export function esconderSplash() {
  const w = window as unknown as { __plinwebSplashPronto?: () => void };
  w.__plinwebSplashPronto?.();
}
