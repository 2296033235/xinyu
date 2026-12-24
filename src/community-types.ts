export type Note = { id: string; body: string; day: string; mine: boolean; flagged: boolean }
export type Wish = Note & { likes: number; liked: boolean; state: string; reply: string; comments: Note[] }
export type Poll = {
  id: string
  title: string
  note: string | null
  options: string[]
  ends: number
  dept: string
  multi: boolean
  named: boolean
  voted: boolean
  closed: boolean
  visibility: string
  results: null | { total: number; counts: number[]; voters?: { name: string; choices: number[] }[] }
}
export type Activity = {
  id: string
  poll: string | null
  title: string
  body: string
  dept: string
  place: string
  starts: number
  minutes: number
  seats: number
  stage: string
  version: number
  signed: number
  waiting: number
  mine: string | null
  position: number | null
  code?: string
  responded: boolean
  attended?: number
  summary: string
  feedback?: { total: number; mean: number | null; notes: string[] }
}
export type CommunityData = {
  wishes: Wish[]
  polls: Poll[]
  events: Activity[]
  flags: { id: string; note: string; reason: string; status: string; body: string; parent: string | null }[]
  scope: string[]
  visibility: string[]
  progress: string[]
  flagReasons: string[]
}
export type Editor =
  | { name: '匿名许愿' }
  | { name: '移除内容' | '举报内容'; n: Note }
  | { name: '回应心愿'; w: Wish }
  | { name: '发起投票'; w?: Wish }
  | { name: '提前截止'; p: Poll }
  | { name: '新建活动'; p?: Poll }
  | {
      name:
        | '编辑草稿'
        | '变更活动'
        | '取消报名'
        | '签到'
        | '满意度反馈'
        | '提交审核'
        | '审核活动'
        | '开放签到'
        | '结束活动'
        | '取消活动'
        | '发布复盘'
      e: Activity
    }
  | { name: '处置举报'; ids: string[]; action: '移除' | '保留' }
export type Run = (
  path: string,
  body: Record<string, unknown>,
  message: string,
  next?: (result: { id: string; status?: string }) => void,
) => Promise<boolean>
