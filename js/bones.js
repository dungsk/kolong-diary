// Rewards for Korong's meadow (dungsk.github.io/kolong). Same file in every Korong app.
// All the apps live on one origin, so a reward is a note in localStorage that the meadow collects when it opens.
// Each reward has an id (app:kind:date) so the same thing is never paid twice. Rewards stay on this device.
const KEY = 'kolong-bones';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };

// returns true if the reward is new
export function reward(id, n, why) {
  const s = read(); s.pending = s.pending || []; s.paid = s.paid || [];
  if (n <= 0 || s.paid.includes(id) || s.pending.some(r => r.id === id)) return false;
  s.pending.push({ id, n: Math.round(n), why });
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { return false; }
  return true;
}
