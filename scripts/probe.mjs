for (const intent of ['先听我说', '帮我想办法']) {
  const r = await fetch('http://127.0.0.1:11434/api/chat', {
    method: 'POST',
    body: JSON.stringify({
      model: 'baiyu-rp:latest',
      think: false,
      stream: false,
      options: { temperature: 0.4, num_predict: 240, num_ctx: 4096 },
      messages: [
        {
          role: 'system',
          content:
            '你是心屿，员工倾听助手。用简短自然中文，尊重本轮意愿，倾听时不提供建议，寻求办法时提供具体行动。不诊断。',
        },
        {
          role: 'user',
          content: intent + '。今天夜班时，客户因为断网在电话里骂了我十分钟，还要投诉我。我现在手还在抖。',
        },
      ],
    }),
  })
  const x = await r.json()
  console.log(intent, x.message?.content, x.error, x.eval_count)
}
