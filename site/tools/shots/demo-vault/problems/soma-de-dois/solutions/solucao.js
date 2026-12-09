function somaDeDois(nums, alvo) {
  const vistos = new Map() // valor -> primeiro índice em que apareceu
  for (let j = 0; j < nums.length; j++) {
    const falta = alvo - nums[j]
    if (vistos.has(falta)) return [vistos.get(falta), j]
    if (!vistos.has(nums[j])) vistos.set(nums[j], j)
  }
  return []
}
