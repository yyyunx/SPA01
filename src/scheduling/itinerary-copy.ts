import type { ScheduleIssueCode, TravelLeg } from './manual-day'

export const scheduleIssueText: Record<ScheduleIssueCode, string> = {
  'invalid-day': '請設定有效的可用時間，結束須晚於開始。',
  'invalid-item': '行程項目的名稱、時間或停留分鐘有誤。',
  'invalid-override': '交通覆寫須為有效且不重複的有向路段。',
  overlap: '時間重疊。',
  'travel-short': '兩站之間的交通時間不足。',
  'travel-missing': '缺少位置資料，請在地圖選擇位置或手動覆寫交通分鐘。',
  closed: '這個停留時段可能遇到休息或打烊，請核對營業時間。',
  'hours-unknown': '營業時間待確認。',
  'day-overflow': '超出當天可用時間。',
  'time-zone': '行程遇到當地時區切換，請調整時間。',
}

export function formatTravelDistance(meters: number) {
  return (meters / 1000).toFixed(1) + ' 公里'
}

export function travelDistanceLabel(leg: TravelLeg) {
  if (leg.meters === null || !Number.isFinite(leg.meters) || leg.meters < 0) return ''
  return (leg.source === 'google' ? '實際路線 ' : '直線 ') + formatTravelDistance(leg.meters)
}

export function travelLegLabel(leg: TravelLeg) {
  const distance = travelDistanceLabel(leg)
  if (leg.source === 'google') return `Google Maps 預估 ${leg.minutes} 分鐘` + (distance && ' · ' + distance)
  if (leg.source === 'omitted') return '路段未納入'
  if (leg.source === 'missing') return '交通資料待補'
  return (leg.source === 'override' ? '手動交通' : '估算交通') + ` ${leg.minutes} 分鐘` + (distance && ' · ' + distance)
}
