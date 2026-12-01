(() => {
  const duration = 2280;
  const draw = 'assets/precision-ai-assemble.webp';
  const undraw = 'assets/precision-ai-undraw-from-assemble.webp';
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const load = (src) => new Promise((resolve, reject) => {
    const image = new Image();
    image.alt = 'Precision AI';
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
  const play = async () => {
    await Promise.all([load(draw), load(undraw)]);
    // A fresh image starts each cached animation at its first frame.
    const image = new Image();
    image.alt = 'Precision AI';
    document.body.replaceChildren(image);
    image.src = draw;
    await wait(duration);
    image.src = undraw;
    await wait(duration);
  };
  play().catch(() => {}).finally(() => window.__TAURI__?.core.invoke('splash_finish'));
})();
