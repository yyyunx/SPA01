export const currencies = {
  TWD: { name: '新台幣', digits: 2 },
  USD: { name: '美元', digits: 2 },
  JPY: { name: '日圓', digits: 0 },
  EUR: { name: '歐元', digits: 2 },
  HKD: { name: '港幣', digits: 2 },
  SGD: { name: '新加坡元', digits: 2 },
} as const
export type Currency = keyof typeof currencies
export const maxMinorAmount = Number.MAX_SAFE_INTEGER

function moneyUnit(currency: Currency) {
  if (!Object.hasOwn(currencies, currency)) throw new Error('請選擇支援的幣別。')
  return currencies[currency]
}

export function parseMoney(text: string, currency: Currency) {
  const { digits } = moneyUnit(currency)
  if (text.trim().length > 64) throw new Error('金額超過可精確保存的範圍。')
  const match = /^(\d+)(?:\.(\d+))?$/u.exec(text.trim())
  if (!match || (match[2]?.length ?? 0) > digits)
    throw new Error('請依幣別輸入非負金額，勿使用逗號或科學記號。')
  const amount =
    BigInt(match[1]) * 10n ** BigInt(digits) + BigInt((match[2] ?? '').padEnd(digits, '0') || '0')
  if (amount > BigInt(maxMinorAmount)) throw new Error('金額超過可精確保存的範圍。')
  return Number(amount)
}

export function formatMoney(amount: number | bigint, currency: Currency) {
  if (typeof amount === 'number' && !Number.isSafeInteger(amount))
    throw new Error('金額須為最小單位整數。')
  const value = BigInt(amount)
  const { digits } = moneyUnit(currency)
  const absolute = value < 0n ? -value : value
  const scale = 10n ** BigInt(digits)
  const whole = new Intl.NumberFormat('zh-TW').format(absolute / scale)
  const fraction = digits ? '.' + String(absolute % scale).padStart(digits, '0') : ''
  return currency + ' ' + (value < 0n ? '-' : '') + whole + fraction
}

export function splitExpense(
  amount: number,
  participants: readonly string[],
): Record<string, number> {
  if (
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    participants.length === 0 ||
    new Set(participants).size !== participants.length ||
    participants.some((id) => !id)
  )
    throw new Error('支出須為正整數金額，並選擇不重複的參與旅伴。')
  const ids = [...participants].sort()
  const count = BigInt(ids.length)
  const value = BigInt(amount)
  return Object.fromEntries(
    ids.map((id, index) => [
      id,
      Number(value / count + (BigInt(index) < value % count ? 1n : 0n)),
    ]),
  )
}
