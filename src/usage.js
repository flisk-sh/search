// Tells usage.flisk.si (flisk-sh/usage, "Flisk Usage and Flisk Wallet" in flisk-sh/connectors) that a person made one counted call, so that
// they see it in Flisk Platform. Never what they asked, which key they used or which page was read. The answer does not wait for it.
// The tokens of a written answer are told by Inference, which knows the model: told here too, they would count twice.
const quiet = (error) => console.warn(JSON.stringify({ usage: 'not counted', error: String(error).slice(0, 100) }));

export function tellCall(env, userId, now, waitUntil) {
  if (!env.USAGE || !waitUntil) return;
  const report = async () => {
    const said = await env.USAGE.report([{ id: crypto.randomUUID(), person: Number(userId), at: now, meter: 'calls', amount: 1, pays: 'flisk' }]);
    if (!said?.ok) quiet(said?.error);
  };
  waitUntil(report().catch((e) => quiet(e?.message ?? e)));
}
