const fnvOffset = BigInt('0xcbf29ce484222325');
const fnvPrime = BigInt('0x100000001b3');

export function terrainKey(x: number, y: number) {
  let hash = fnvOffset;
  for (const char of `${x},${y}`) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(char.charCodeAt(0))) * fnvPrime);
  }
  return hash.toString(36);
}
