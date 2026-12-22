# language: zh-CN
功能: 电商视频独立服务（自由创作 + 历史记录）
  作为运营同学
  我希望不登录、不扣积分就能创作并查看历史
  以便在本地/内网直接使用

  背景:
    假设 本地前端已启动在 http://127.0.0.1:5173
    并且 本地 Supabase API 已启动在 http://127.0.0.1:54321
    并且 Edge Function free-generate 与 poll-video-tasks 可用
    并且 已配置 SEEDANCE_API_KEY

  @ui @routing
  场景: 打开根路径应跳转到自由创作
    当 我打开 "/"
    那么 地址应变为 "/free"
    并且 页面应出现文案「开始生成视频」
    并且 页面不应出现「登录」按钮

  @ui @routing
  场景: 顶栏可进入历史记录
    假设 我在自由创作页
    当 我点击顶栏「历史记录」
    那么 地址应变为 "/history"
    并且 页面应能加载历史列表区域（无登录拦截）

  @ui @routing
  场景: 历史页可回到自由创作
    假设 我在历史记录页
    当 我点击顶栏「自由创作」
    那么 地址应变为 "/free"

  @ui @validation
  场景: 空提示词禁止生成
    假设 我在自由创作页
    并且 提示词输入框为空
    当 我点击「开始生成视频」
    那么 应出现错误提示「请输入视频提示词」
    并且 不应新建 video_records 中 status=processing 的本轮任务

  @e2e @generate
  场景: 无登录填写提示词可发起生成
    假设 我在自由创作页且未登录
    当 我在提示词框输入一段有效文案
    并且 我点击「开始生成视频」
    那么 应创建一条 source=free_creation 的 video_records
    并且 记录最终应获得 task_id（Seedance 已接单）
    并且 页面不应弹出积分确认或登录要求

  @e2e @generate @slow
  场景: 生成任务可被轮询推进状态
    假设 已存在一条 processing 且带 task_id 的自由创作记录
    当 poll-video-tasks 周期性执行
    那么 该记录状态应在超时前变为 completed 或 failed（不得永久卡死无状态）
    # 说明: completed 依赖 Seedance 出片；failed 也算链路闭环

  @api @history
  场景: 未登录可查询历史记录
    当 使用 anon key 查询 video_records
    那么 HTTP 状态应为 200
    并且 返回 JSON 数组

  @api @rls
  场景: 未登录可插入自由创作记录
    当 使用 anon key 插入一条 showcase 记录
    那么 HTTP 状态应为 201
    并且 返回记录含 id
