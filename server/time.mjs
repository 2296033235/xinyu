// 北京时间，无法确定的时间留空由工会补充
export function parseSchedule(q, now = Date.now()) {
  const date = new Date(now + 8 * 3600000)
  const iso = q.match(/(\d{4})-(\d{1,2})-(\d{1,2})/)
  const day = q.match(/(下)?(?:周|星期)([日天一二三四五六])/)
  if (iso) date.setUTCFullYear(+iso[1], +iso[2] - 1, +iso[3])
  else if (day) {
    const d = '日一二三四五六'.indexOf(day[2]) <= 0 ? 7 : '日一二三四五六'.indexOf(day[2])
    let delta = d - (date.getUTCDay() || 7)
    if (day[1] || delta < 0) delta += 7
    date.setUTCDate(date.getUTCDate() + delta)
  } else if (/明天|后天/.test(q)) date.setUTCDate(date.getUTCDate() + (q.includes('后天') ? 2 : 1))
  else if (!/今天/.test(q)) return ''
  const t = q.match(
    /(上午|早上|下午|晚上|中午)?\s*(\d{1,2}|十[一二]?|[零一二两三四五六七八九])(?:点|时|:|：)(\d{1,2}|半)?/,
  )
  if (!t) return ''
  let h = Number(
    t[2]
      .replace('两', '二')
      .replace('十二', '12')
      .replace('十一', '11')
      .replace('十', '10')
      .replace(/[零一二三四五六七八九]/g, (c) => String('零一二三四五六七八九'.indexOf(c))),
  )
  const m = t[3] === '半' ? 30 : +(t[3] || 0)
  if (/下午|晚上|中午/.test(t[1]) && h < 12) h += 12
  if (h > 23 || m > 59) return ''
  date.setUTCHours(h, m)
  return date.toISOString().slice(0, 16)
}
