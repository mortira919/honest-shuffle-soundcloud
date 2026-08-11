/**
 * Fisher–Yates (Knuth) shuffle — uniform random permutation.
 * Every track has equal probability regardless of age / position.
 */
function fisherYatesShuffle(items) {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

if (typeof window !== "undefined") {
  window.HSShuffle = { fisherYatesShuffle };
}
