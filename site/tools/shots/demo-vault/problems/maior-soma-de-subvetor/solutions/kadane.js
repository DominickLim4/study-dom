function maiorSomaSubvetor(nums) {
  if (nums.length === 0) return 0
  let melhor = nums[0]
  let atual = nums[0]
  for (const x of nums.slice(1)) {
    atual = Math.max(x, atual + x) // continuar o trecho ou recomeçar em x
    melhor = Math.max(melhor, atual)
  }
  return melhor
}
