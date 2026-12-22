// Keep the original cadence across refresh rates. Drop missed ticks after a stall
// instead of replaying several updates with stale, pre-resolved inputs.
export function nextFrameDeadline(now: number, due: number, interval: number) {
  return now - due >= interval ? now + interval : due + interval;
}

// Only an explicit component-local scalar patch can opt into press-time dispatch.
// In particular, navigation, forms and saved Actions still require normal clicks.
export function pressPatch(raw: string | null) {
  if (!raw) return null;
  try {
    const input = JSON.parse(raw);
    if (input?.op !== 'patch' || input.onPress !== true || input.scope !== undefined ||
        !input.values || typeof input.values !== 'object' || Array.isArray(input.values)) return null;
    return { op: 'patch', values: input.values };
  } catch { return null; }
}
