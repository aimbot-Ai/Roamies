const positions = {
  frontal_lobe: [.20, .27], parietal_lobe: [.52, .14], temporal_lobe: [.22, .64],
  occipital_lobe: [.81, .34], cerebellum: [.79, .69], spinal_cord: [.53, .85], central_core: [.50, .50],
};

// The workspace owns region selection and activity. This renderer can be replaced without changing either.
export function mountNetwork(canvas, labels, regions, selectRegion) {
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const buttons = new Map();
  const nodes = regions.flatMap((region, index) => {
    const [x, y] = positions[region.id];
    const button = document.createElement('button');
    button.textContent = region.name;
    button.style.setProperty('--region', region.color);
    button.style.left = `${x * 100}%`;
    button.style.top = `${y * 100}%`;
    button.addEventListener('click', () => selectRegion(region.id));
    labels.append(button);
    buttons.set(region.id, button);
    return Array.from({ length: 12 }, (_, i) => {
      const angle = i * 2.39996 + index;
      const radius = .035 + .011 * i;
      return { region, x: x + Math.cos(angle) * radius, y: y + Math.sin(angle) * radius * .68, phase: angle };
    });
  });
  let active = new Set(), width = 0, height = 0, frame;
  function draw(now) {
    if (!ctx || !width || !height) return;
    ctx.clearRect(0, 0, width, height);
    const t = reduced ? 0 : now / 1600;
    nodes.forEach((node, i) => {
      const x = node.x * width, y = node.y * height;
      for (const other of nodes.slice(i + 1)) {
        const distance = Math.hypot(node.x - other.x, node.y - other.y);
        if (distance > .19) continue;
        ctx.globalAlpha = (.19 - distance) * (active.has(node.region.id) ? 4 : 2);
        ctx.strokeStyle = node.region.color;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(other.x * width, other.y * height);
        ctx.stroke();
      }
      ctx.globalAlpha = active.has(node.region.id) ? 1 : .47 + .22 * Math.sin(node.phase + t);
      ctx.fillStyle = node.region.color;
      ctx.beginPath();
      ctx.arc(x, y, (i % 5 ? 1.8 : 3), 0, 2 * Math.PI);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }
  function tick(now) {
    draw(now);
    frame = requestAnimationFrame(tick);
  }
  new ResizeObserver(() => {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    cancelAnimationFrame(frame);
    if (!width || !height || !ctx) return;
    const scale = devicePixelRatio || 1;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (reduced) draw(0);
    else frame = requestAnimationFrame(tick);
  }).observe(canvas);
  return {
    setActivity(ids) {
      active = new Set(ids);
      for (const [id, button] of buttons) button.classList.toggle('active', active.has(id));
      if (reduced) draw(0);
    },
  };
}
