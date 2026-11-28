import type { ScheduleIssueCode } from './manual-day'

export const scheduleIssueText: Record<ScheduleIssueCode, string> = {
  'invalid-day': '請設定有效的可用時間，結束須晚於開始。',
  'invalid-item': '行程項目的名稱、時間或停留分鐘有誤。',
  'invalid-override': '交通覆寫須為有效且不重複的有向路段。',
  overlap: '時間重疊。',
  'travel-short': '兩站之間的交通時間不足。',
  'travel-missing': '缺少位置資料，請補上座標或手動覆寫交通分鐘。',
  closed: '營業窗口無法容納這次停留，請核對營業時間。',
  'hours-unknown': '營業時間待確認。',
  'day-overflow': '超出當天可用時間。',
}
