# 心屿在线演示

[打开员工端](https://2296033235.github.io/xinyu/)　[打开管理端](https://2296033235.github.io/xinyu/admin/)

这是使用虚构样例的公开演示。网站不接入企业内网、真实员工账号或外部咨询机构，不能用于实际求助或存放个人资料。本机试点版及其配置与演示站独立。

## 双端体验

1. 在同一个普通浏览器中打开员工首页，从顶部“打开管理端”新开标签页。两个标签页保存各自的登录会话，初始身份为员工林夏与工会沈禾。
2. 员工在心愿墙写一句虚构建议。切换至工会的心愿墙，点刷新查看并回应。员工点刷新可看到办理进度。可继续发起投票，票选结果能转成活动草稿。
3. 工会的问卷与报告中可以查看客户服务部的两期达标汇总，或从头像切换到本单位正职。员工从“专业帮助”申请授权时只用虚构分机号。切换到专员查看，员工可撤销。
4. 无痕窗口、不同浏览器和另一台设备默认拥有各自的演示空间。清除网站数据会丢失访问此空间的凭证。演示空间自首次创建起最多可用 24 小时，过期禁止继续读取，由存储闹钟清理。清理后的底层服务备份受托管平台的保留策略约束。
5. 同一个演示空间中的演示身份可以任意切换。无论看见何种隐私文案，都只能输入虚构内容，不要输入真实身份、健康或客户资料。

## 模型与限额

演示站使用 Cloudflare Workers AI。访客在当前标签页首次发起 AI 任务前，需确认只输入虚构样例。切换身份后重新确认，也可点头像撤回。确认前不向模型提交内容。聊天默认临时，不从数据库读入对话记忆。关闭临时模式后，已开启的对话会按聊天功能的设置保留在演示空间里。沙盘仅在点击邀请并同意后发送勾选的变化与当次文字。工会助手的汇总数由后端计算，生成的课程和活动需要检查与发布操作。

演示空间最多每分钟 6 次模型调用，全生命周期 20 次。每个自然日按 UTC 单独统计，全站最多 100 次模型调用，并预扣最多 5,400 个估算额度单位。以输入字节数和最大输出 token 计算保守估值，额度不足时拒绝生成。调用失败仍占用额度。此处的估算不能替代账号侧用量账单。文字内容和身份不进入全站计数表。[模型说明](https://developers.cloudflare.com/workers-ai/models/glm-4.7-flash/) · [计价参考](https://developers.cloudflare.com/workers-ai/platform/pricing/)

本机默认运行模式仅连接 Ollama。仓库不包含云端部署授权、本机私钥或用户数据库。

## 部署构成

- GitHub main 分支保存源码。gh-pages 分支只发布 `npm run build:site` 在 showcase 生成的静态资源。应用在 /xinyu/ 子路径下运行，独立管理端入口在 /xinyu/admin/。
- `edge/worker.mjs` 是在线演示的请求入口。Cloudflare Worker 通过 ROOMS 绑定选择独立的 SQLite Durable Object。每个空间单独初始化随机密钥、虚构用户、问卷和活动。QUOTA 绑定只协调共用限额。在线和 Windows 版本共用业务模块。浏览器仅对已校验的课件内容执行 PPTX 渲染，实际发布仍经后端复核。
- `npm run build:worker` 生成 edge/build/worker.mjs。通过 Cloudflare Workers 代码上传接口部署 ES module，兼容日期 2026-12-24，开启 nodejs_compat。首次迁移包含两个 new_sqlite_classes，XinyuRoom 与 DemoQuota。分别绑定 ROOMS 与 QUOTA，Workers AI 绑定名为 AI。部署不带任何企业密钥。请不要在访问日志中记录请求体、请求头、授权详情或消息内容。
- 重新托管时，替换 edge/worker.mjs 的前端源、跳转地址以及 src/cloud.ts 和 edge/build-site.mjs 的域名和部署路径。跨域仅放行指定 GitHub Pages 源。不要复用公开演示配置承载真实业务。
- 参考 [SQLite 存储接口](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)、[Workers AI 绑定](https://developers.cloudflare.com/workers-ai/configuration/bindings/) 和 [Workers 加密支持](https://developers.cloudflare.com/workers/runtime-apis/nodejs/crypto/)。

## 验证

执行 `npm test` 检查本机后端。`npm run test:online` 会在新的临时演示空间验证权限、不同空间隔离、双端联动和未授权的 AI 请求拦截。增加 `-- --ai` 会消费在线演示额度，以虚构输入做真实推理。
