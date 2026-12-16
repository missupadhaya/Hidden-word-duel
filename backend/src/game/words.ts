export const WORD_DICTIONARY: readonly string[] = [
  // 5-letter words
  'ARRAY', 'ASYNC', 'AWAIT', 'BADGE', 'BLAZE', 'BOARD', 'BRAIN', 'BRAVE',
  'CACHE', 'CHAIN', 'CHESS', 'CLASH', 'CLOUD', 'CRAFT', 'CRISP', 'CYCLE',
  'DEBUG', 'DELTA', 'DRIFT', 'EMBER', 'EPOCH', 'FETCH', 'FLAME', 'FLASH',
  'FOCUS', 'FORGE', 'FRAME', 'GHOST', 'GRAPH', 'GUARD', 'INDEX', 'INPUT',
  'LASER', 'LAYER', 'LOGIC', 'MAGIC', 'MATCH', 'MERGE', 'MODEL', 'NEXUS',
  'NODES', 'ORBIT', 'PATCH', 'PIXEL', 'PRIME', 'PROXY', 'PULSE', 'QUERY',
  'QUEST', 'QUEUE', 'RADAR', 'REACT', 'REALM', 'RELAY', 'ROUTE', 'SCALE',
  'SCOPE', 'SCORE', 'SHARD', 'SHIFT', 'SMART', 'SOLAR', 'SPARK', 'STACK',
  'STAGE', 'STATE', 'STORM', 'STYLE', 'SWIFT', 'TOKEN', 'TRACE', 'TRACK',
  'TRAIL', 'VAULT', 'WHALE', 'WIDTH', 'YIELD',
  // 6-letter words
  'ANCHOR', 'BINARY', 'BRANCH', 'BRIDGE', 'BUFFER', 'CIPHER', 'CLIENT', 'COMMIT',
  'CURSOR', 'CUSTOM', 'DEPLOY', 'DOCKER', 'DOMAIN', 'ENGINE', 'EXPORT', 'FILTER',
  'FORMAT', 'GALAXY', 'GLOBAL', 'HANDLE', 'IMPORT', 'INJECT', 'KERNEL', 'LAUNCH',
  'MATRIX', 'MEMORY', 'METHOD', 'MODULE', 'MOTION', 'OBJECT', 'ORIGIN', 'OUTPUT',
  'PACKET', 'PARSER', 'PLUGIN', 'PORTAL', 'PRISMA', 'PUZZLE', 'RANDOM', 'RECORD',
  'RENDER', 'RETURN', 'ROUTER', 'SCHEMA', 'SCRIPT', 'SEARCH', 'SERVER', 'SIGNAL',
  'SOCKET', 'SOURCE', 'SPIRIT', 'STREAM', 'STRING', 'SWITCH', 'SYMBOL', 'SYNTAX',
  'SYSTEM', 'TARGET', 'THREAD', 'TOGGLE', 'TUNNEL', 'UPDATE', 'VECTOR', 'VERTEX',
  'WIDGET', 'WINDOW',
  // 7-letter words
  'ARCHIVE', 'BACKEND', 'BALANCE', 'BROWSER', 'CAPTURE', 'CHANNEL', 'CIRCUIT', 'CLUSTER',
  'COMMAND', 'COMPILE', 'CONNECT', 'CONSOLE', 'CONTEXT', 'CRYSTAL', 'DEFAULT', 'DIAMOND',
  'DIGITAL', 'DYNAMIC', 'ELEMENT', 'ENCRYPT', 'EXPLORE', 'GATEWAY', 'HORIZON', 'JOURNEY',
  'KEYWORD', 'NETWORK', 'PATTERN', 'PAYLOAD', 'PIONEER', 'PROCESS', 'PROFILE', 'PROMISE',
  'QUANTUM', 'RUNTIME', 'SANDBOX', 'SESSION', 'STORAGE', 'TRAFFIC', 'VIRTUAL',
];

export function pickRandomWord(usedWords: Set<string>): string {
  const candidates = WORD_DICTIONARY.filter((word) => !usedWords.has(word));
  const pool = candidates.length > 0 ? candidates : WORD_DICTIONARY;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function generateBotGuess(word: string, revealedTiles: boolean[]): string {
  const revealedCount = revealedTiles.filter(Boolean).length;
  const ratio = revealedCount / word.length;

  // Bot becomes progressively more likely to deduce the word as tiles reveal
  const solveChance = ratio < 0.25 ? 0.03 : ratio < 0.5 ? 0.14 : ratio < 0.75 ? 0.42 : 0.75;
  if (Math.random() < solveChance) {
    return word;
  }

  // Otherwise pick a dictionary word of the same length matching revealed letters, or a random same-length word
  const sameLength = WORD_DICTIONARY.filter((w) => w.length === word.length && w !== word);
  const matching = sameLength.filter((candidate) =>
    revealedTiles.every((rev, idx) => !rev || candidate[idx] === word[idx]),
  );

  if (matching.length > 0) {
    return matching[Math.floor(Math.random() * matching.length)];
  }
  if (sameLength.length > 0) {
    return sameLength[Math.floor(Math.random() * sameLength.length)];
  }
  return word;
}
