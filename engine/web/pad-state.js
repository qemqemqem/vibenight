// Whether the phone's controller should open, close or stay as it is when a new state comes in.
// playId: the play on screen (0: none). padFor: the play the controller was last opened for.
// joining: the play this phone has tapped Join for and heard nothing back about yet (0: none).
// While that answer is on its way, states that don't list this phone still arrive: other people are joining too.
export function padMove({ open, padFor, playId, phase, controller, joined, joining }) {
  if (open) return playId && playId === padFor && (joined || joining === playId) ? 'stay' : 'close';
  return joined && playId !== padFor && phase !== 'outro' && controller !== 'none' ? 'open' : 'stay';
}
