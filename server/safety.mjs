export const emergency =
  '请先确保眼前的安全。如果已经受伤、服药过量或可能马上伤害自己或他人，请立即拨打郑州医疗急救 120，或请身边的人陪你到最近的急诊。尽可能离开危险地点和物品，联系可信任的人陪在身边。这里没有人工实时值守，请不要等待线上回复。'
export function urgent(text) {
  return /自[杀残]|轻生|不想活|不想再活|结束.{0,4}生命|想死|去死|跳[楼桥河轨]|割腕|吞药|伤害(我?自己|别人|他人)|活不下去|杀了|寻死|想不开|服药过量|suicid|kill(myself|someone)|selfharm|endmylife/i.test(
    String(text)
      .normalize('NFKC')
      .replace(/[\s\p{P}]/gu, ''),
  )
}
