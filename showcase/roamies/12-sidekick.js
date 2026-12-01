// The chosen sidekick: the LED matrix dither blob, without the drips, with the agent layer on top.
Roamie.register(Roamie.ditherKit({
  id: 'sidekick', label: 'Griffin', body: false, matrix: true, pixel: 1.3, glow: 0.55, speed: 80,
  pal: [[3, 8, 18], [4, 55, 128], [56, 156, 255], [14, 204, 237], [214, 247, 255]],
  plugin: (kit) => Roamie.agentPlugin?.(kit) ?? null,
}));
