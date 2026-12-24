# 接口与数据分区

所有路径在 /api 下。仅 /session 与 /login 允许未登录访问。POST 请求为 JSON 对象，浏览器携带 xy 会话 Cookie 与 X-CSRF-Token。客户端为写请求生成 Idempotency-Key，短时间内同一会话同路径重复键返回 409。关键数据的归属、唯一性和版本另在业务层复查。GET 可带 X-Session-Check 检测多标签换号。错误返回 error 字符串，未登录为 401，权限错误为 403，需对无关人员隐藏对象存在性的路径使用 404。

| 服务文件 | 接口与职责 | 有权读取 |
|---|---|---|
| app.mjs、data.mjs | /login、/session、/logout、/inbox、/overview | 当前会话。员工仅查本人日程与进度，工会仅查运营汇总 |
| chat.mjs、model.mjs、safety.mjs | /chat、/chat/send、/chat/memory、/chat/clear、/mood | 员工本人。模型仅在服务端调用，无浏览器密钥 |
| sand.mjs、src/sand-state.ts | /sand/list、保存、详情、删除、/sand/invite | 员工本人。邀请只接收选中的变化和当次讲述 |
| survey.mjs、survey-catalog.mjs、survey-policy.mjs | /survey/list、/survey/drafts、/survey/publish、/survey/entry、/survey/report、/survey/actions | 员工本人、工会及本单位正职分别持有不同视图。发布与作答分开 |
| survey-care.mjs | /survey/care、详情、版本监听、申请、接收与撤回 | 本人和当前被授权的专员。监听只返回变更布尔值 |
| community.mjs | /community/list、心愿操作、投票、活动和反馈 | 按工会、员工、投票范围和活动范围区分。匿名证明逐对象生成 |
| studio.mjs、curriculum.mjs | /studio、/studio/ask、/studio/save、/studio/export、/learn | 工会编辑与复核、员工阅读已发布且适用的内容 |
| delivery.mjs、time.mjs | /calendar、创建、取消与重试 | 工会计划和汇总回执，员工只在本人信箱收到消息 |

服务层使用同步 SQLite 事务。在事务外等待模型或邮件，避免持有写锁。已发布内容通过复用为新草稿修订，员工学习进度以课程及员工联合键保存。单人程序测试可用 tests/harness.mjs 的 fixture 建独立临时库，在 finally 中关闭实例。接口参数、冲突、权限和不变量以 tests 下集成测试为可执行示例。

