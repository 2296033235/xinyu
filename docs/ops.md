# 心屿离线运维

所有命令从应用根目录运行，适用于 Node.js 24.16 及以上的随包验证环境。示例均在 Windows PowerShell 下执行。运维脚本在当前 Windows 用户的权限下运行，仅将运行目录、备份目录、密钥读取权授予受托服务账号和离线管理员。先核对当前目录和环境，不要直接在已有真实数据上试演示命令。

## 停服并确认环境

在心屿服务终端按 Ctrl+C，等待进程退出。用任务计划或服务管理器托管时，先暂停自动重启。关闭所有直接读写 SQLite 的工具。不要删除 SQLite 日志或手动解除锁。

- XY_MODE 未设置时默认 demo。显式设置只接受 demo 和 pilot。数据库和密钥分别命名为 demo.sqlite、demo.secret 与 pilot.sqlite、pilot.secret。两套环境建议使用不同的数据目录与操作系统账号。
- XY_DATA 未设置时使用工作目录下的 .local。XY_BACKUP_DIR 默认在该目录名称后追加 .backups，生成同级目录。设置覆盖值时应指向运行目录之外的受控位置。
- 正式入口 server/main.mjs 和 scripts/ops.mjs 在对应目录内使用独立 SQLite 排他锁。运行中会产生指示进程号的 .pid 文件。异常退出后操作系统自动释放排他锁，下次启动刷新进程号。直接调用 createApp、第三方数据库工具和文件复制不会自动遵守这把锁。
- 使用本地支持原子重命名和文件锁的文件系统。不要让网盘、同步软件或网络共享直接托管活库。磁盘空间须能同时容纳现库、暂存副本及撤销用备份。

## 演示备份、重置和恢复

```powershell
$env:XY_MODE = 'demo'
$env:XY_DATA = Join-Path (Get-Location) '.local'
npm run backup
```

备份成功后记录控制台打印的完整目录。首次启动前没有数据库，应先启动应用初始化，或在确认演示环境后执行重置。

```powershell
npm run reset -- --confirm reset-demo
```

此命令仅接受演示环境。已有演示库会先生成 before-reset 备份，随后用相同密钥重建虚构数据。重置不会删除备份、其他文件或试点库。恢复原演示数据时，将下列变量替换为已核对的**完整备份文件夹**，保留该文件夹内的两个文件名。

```powershell
$source = Read-Host '已校验的演示备份目录'
npm run restore -- --file "$source" --confirm restore-demo
npm start
```

恢复后所有旧登录失效。检查心愿、课程和定时计划的时间与状态。脚本会在替换已有可读库之前创建 before-restore 备份。若要回退，用相同恢复命令指定这次覆盖前生成的目录。

## 试点用户

在已创建且受保护的试点目录启用独立账号。不要在命令参数、脚本或工单里书写口令。账号示例仅用于说明字段，请换成已批准的值。

```powershell
$env:XY_MODE = 'pilot'
$env:XY_DATA = 'D:\HeartIsland\pilot-data'
$env:XY_BACKUP_DIR = 'E:\HeartIslandBackup\pilot'
node scripts/ops.mjs add-user --id staff01 --name '试点员工' --role employee --dept '客户服务部' --job '客服'
node scripts/ops.mjs add-user --id union01 --name '试点管理员' --role union
node scripts/ops.mjs add-user --id reviewer01 --name '试点复核人' --role union
node scripts/ops.mjs add-user --id lead01 --name '试点正职' --role leader --dept '客户服务部'
node scripts/ops.mjs add-user --id care01 --name '试点专员' --role care
$env:XY_REVIEWERS = 'reviewer01'
```

账号名由字母、数字、点、下划线和连字符构成，长度为 2 至 64 位，首字符须为字母或数字。角色必须明确指定，重复账号拒绝覆盖。工会与专员分别归属公司工会与关爱中心。员工、单位正职可选客户服务部、网络维护部、公众客户部、政企客户部、装维服务部。启用企业邮件前应另行核对员工账号与邮件本地部分是否一致。

交互输入两次相同的 15 至 256 个字符口令，终端隐藏输入。自动化录入可使用 --password-stdin 从受控凭据管理器的标准输入管道读取单行口令。示例账号不自动创建，试点模式不会载入演示用户。首次 add-user 会初始化试点认证库，第一次正常启动再初始化业务表。

```powershell
node scripts/ops.mjs disable-user --id staff01 --confirm disable-staff01
node scripts/ops.mjs set-password --id staff01 --confirm activate-staff01
```

禁用立即清除该账号的旧会话并保留业务记录。set-password 在设置新密码后同时启用账号，需先核验在职状态和权限。再次启动前确认变量仍在当前终端。如通过服务运行，应在服务运行环境显式设置试点变量。试点会话使用 Secure Cookie，正式访问须使用受信任 HTTPS 入口。

## 备份介质与试点恢复

备份目录只包含 data.sqlite 和 manifest.json。清单记录环境、版本、生成时间、大小、SHA-256 与 HMAC。备份使用 SQLite 快照接口、完整性和外键检查，再在同一文件系统中重命名暂存目录。恢复先校验清单、密钥、大小、文件哈希和 SQLite 结构，在运行目录下暂存并准备恢复副本，再以单次重命名替换数据库文件。任何前置校验失败都不会覆盖活库。若遇到残留日志、现库损坏或空间不足，保留现场并在独立空目录演练恢复。

备份中仍有账号、公开内容和运营资料，整个库未做透明加密。应将备份放在加密介质并限制访问，按企业留存策略清理，密钥单独托管到获批的凭据保管位置。密钥丢失后无法通过校验或解密私密字段。灾备恢复到新目录时先从保管处放回**同一环境的原始 .secret 文件**，保持文件名与内容不变。在此之前不要启动空库生成新密钥。

```powershell
$env:XY_MODE = 'pilot'
$env:XY_DATA = 'D:\HeartIsland\pilot-data'
$env:XY_BACKUP_DIR = 'E:\HeartIslandBackup\pilot'
$env:XY_ENABLE_EMAIL = 'no'
npm run backup
$source = Read-Host '核对后的试点备份目录'
npm run restore -- --file "$source" --confirm restore-pilot
```

试点恢复会使旧会话失效、冻结所有恢复账号、清空尚留有内容的旧关爱授权详情并标为已撤回、取消尚未执行的企业邮件排程。此设计避免快照恢复重新开放过期权限或重复外发。恢复后的旧数据可能包含快照生成后曾删除的私有记录。恢复管理员必须先核对快照后的删除请求、离职和权限变更、计划执行回执，依据批准的留存与擦除流程完成处理。再用 set-password 逐个启用经复核的账号。员工需要重新发起授权。站内消息和未到期的站内计划随快照保留，首次启动会处理已到期的站内计划。

## 回归验证

```powershell
node --test tests/ops.test.mjs
```

三组测试均在临时目录使用虚构记录，不接触应用运行库。实际覆盖了备份与校验、重置、恢复后业务与排程持久化、旧会话失效、错误环境、篡改清单和文件被拒、禁用与改密、恢复后授权和外发隔离、运行中排他与服务异常退出后重新备份。已在当前 Windows 主机通过。密码测试使用受控管道，不涉及真实账号或企业邮件网关。异机灾备、断电故障、外部密钥托管和企业账号目录尚需试点验证。
