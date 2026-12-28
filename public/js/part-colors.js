const ROLE_COLORS = {
  soprano: '#f472b6',
  alto: '#38bdf8',
  tenor: '#34d399',
  bass: '#a78bfa',
  piano: '#94a3b8',
};
export const PALETTE = ['#f472b6', '#38bdf8', '#34d399', '#a78bfa', '#fbbf24', '#fb923c', '#a3e635', '#f87171', '#94a3b8'];

/**
 * One colour for each part, in the order of the parts. Soprano, alto, tenor, bass and piano keep
 * their usual colours; any other part, or a second one of the same voice, gets one that is still free.
 * A colour that somebody chose for a part (`color`) comes first, and leaves the others as they are.
 */
export function partColors(tracks) {
  const roles = (tracks || []).map((track) => track.role);
  const colors = roles.map((role, i) => (roles.indexOf(role) === i && ROLE_COLORS[role]) || '');
  const free = PALETTE.filter((color) => !colors.includes(color));
  let next = 0;
  const usual = colors.map((color, i) => color || (tracks[i].copyOf != null ? '' : next < free.length ? free[next++] : PALETTE[next++ % PALETTE.length]));
  const chosen = usual.map((color, i) => tracks[i].color || color);
  // Copies come last, so that adding one never changes another part's colour.
  return chosen.map((color, i) => color || (chosen[i] = PALETTE.find((c) => !chosen.includes(c)) || PALETTE[i % PALETTE.length]));
}
