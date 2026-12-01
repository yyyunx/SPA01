export function personalBudgetProgress(limit: number | null, owed: bigint) {
  if ((limit !== null && (!Number.isSafeInteger(limit) || limit < 0)) || owed < 0n)
    throw new Error('個人預算與負擔須為非負最小單位整數。')
  const remaining = limit === null ? null : BigInt(limit) - owed
  return {
    used: owed,
    remaining,
    over: remaining !== null && remaining < 0n,
    percentage:
      limit === null || limit === 0 ? null : Number((owed * 10000n) / BigInt(limit)) / 100,
  }
}
