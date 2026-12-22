# BDD 测试报告（电商视频独立服务）

- 时间：2026-12-18
- Feature：`bdd/ecommerce-video.feature`
- 执行器：`bdd/run-ui-bdd.mjs`（ego-browser）+ `bdd/run-api-bdd.mjs`

## 总览

| 套件 | 总数 | PASS | FAIL |
|------|------|------|------|
| UI BDD | 5 | 5 | 0 |
| API/E2E BDD | 5 | 5 | 0 |
| **合计** | **10** | **10** | **0** |

## 场景明细

### UI

| ID | 场景 | 结果 | 证据要点 |
|----|------|------|----------|
| UI-01 | 根路径跳转 /free，无登录按钮 | PASS | url=`/free`，loginCount=0 |
| UI-02 | 顶栏进历史且无登录拦截 | PASS | `/history`，可见自由创作记录列表 |
| UI-03 | 历史回自由创作 | PASS | url=`/free` |
| UI-04 | 空提示词禁止生成 | PASS | 文案「请输入视频提示词」；processing 计数不变 |
| UI-05 | 无登录填提示词可发起生成 | PASS | 无积分弹窗；DB 出现记录且带 task_id；UI「生成中」 |

### API / E2E

| ID | 场景 | 结果 | 证据要点 |
|----|------|------|----------|
| API-00 | functions 可达 | PASS | free-generate OPTIONS 200；poll 200 |
| API-01 | anon 可查历史 | PASS | REST 200 |
| API-02 | anon 可插入记录 | PASS | REST 201 |
| E2E-01 | 发起生成得 task_id | PASS | taskId=`cgt-20261218141147-vy2ka` |
| E2E-02 | poll 推进至终态 | PASS | status=`completed`，约 2 分钟内出片 |

## 发现的缺陷（非 FAIL，但需修）

1. **`video-outputs` Storage Bucket 缺失**  
   - 证据：functions 日志 `[poll-video-tasks] Storage 上传失败： Bucket not found`  
   - 影响：`completed` 时 `video_url` 回落到火山临时 TOS 链接（约 24h 过期），无法永久落本地存储  
   - 建议：补建 `video-outputs`（及确认 `product-images`）bucket + 策略

2. **默认模型（Seedance 2.0 标准版）出片更慢**  
   - UI 默认模型生成的多条记录在 E2E-02 通过后仍可能短时间保持 `processing`  
   - Mini 模型（API 用例）已 completed，说明链路本身通

## 产物路径

- `app/bdd/ecommerce-video.feature`
- `app/bdd/report-ui.json` / `report-ui.log`
- `app/bdd/report-api.json` / `report-api.log`
- `app/bdd/REPORT.md`
