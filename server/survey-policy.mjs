import { readFileSync } from 'node:fs'
import { library } from './survey-catalog.mjs'

// This hook implements an organization's approved invitation rule. It is deliberately separate
// from scoring and from authorization. A matched rule neither stores a flag nor notifies anyone.
export function approvedSupport(path = process.env.XY_SURVEY_POLICY) {
  if (!path) return () => null
  const cfg = JSON.parse(readFileSync(path, 'utf8'))
  const rule = library.find((q) => q.id === cfg.template)
  const expiry = Date.parse(cfg.expires)
  const signed = Date.parse(cfg.reviewed)
  if (
    !rule ||
    rule.version !== cfg.version ||
    !Number.isSafeInteger(cfg.minTotal) ||
    cfg.minTotal < 1 ||
    cfg.minTotal > rule.questions.length * 3 ||
    typeof cfg.reviewRef !== 'string' ||
    !cfg.reviewRef.trim() ||
    cfg.reviewRef.length > 64 ||
    typeof cfg.approver !== 'string' ||
    !cfg.approver.trim() ||
    !Number.isFinite(signed) ||
    !Number.isFinite(expiry) ||
    signed >= expiry ||
    cfg.status !== 'approved'
  ) {
    throw new Error('关爱支持规则缺少完整审核记录或不匹配当前问卷版本')
  }
  return (form, score, submitted, now = Date.now()) => {
    if (
      !submitted ||
      submitted < signed ||
      submitted > expiry ||
      now >= expiry ||
      now < signed ||
      form.id !== rule.id ||
      form.version !== rule.version ||
      score < cfg.minTotal ||
      JSON.stringify(rule.questions) !== JSON.stringify(form.questions)
    )
      return null
    return { reference: cfg.reviewRef, minTotal: cfg.minTotal, expires: expiry }
  }
}
