// Alexander Holm's Salamander grand, sampled every minor third.
export const roots = Array.from({ length: 20 }, (_, i) => ({
  midi: 36 + 3 * i,
  file: ['C', 'Ds', 'Fs', 'A'][i % 4] + (2 + Math.floor(i / 4)) + '.mp3',
}))
