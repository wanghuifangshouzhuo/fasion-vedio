# Fashion Video 本地工作台

一个运行在本机的女装短视频工作台。支持从商品图直接创作，也支持从参考视频或关键帧提取镜头结构，随后完成人工审稿、分镜、费用确认和视频预览。

## 运行

1. 将本目录放在已有 Fashion Video 项目根目录下，例如 `<项目根目录>/fashion-workbench`。
2. 准备 Python、Pillow、FFmpeg、FFprobe、已登录的 Codex CLI 和已安装的 `fashion-video` Skill。
3. 后端从项目根目录下的 `output/fashion-video-cli-check-20261128/invocation-backend.json` 读取原有 CLI 验收配置。若需要重新配置，可以把 [示例文件](invocation.example.json) 复制到该位置，再填入本机路径、已确认可用的模型和可选的子进程代理设置。项目根目录的 `.env` 可配置火山方舟的 `ARK_API_KEY`，供实际付费生成使用。
4. 运行 [Start-Workbench.ps1](Start-Workbench.ps1)，浏览器会打开 [本地工作台](http://127.0.0.1:8765/)。

首页的历史示例读取项目里的 `output/dusty-pink-formal-10s`，包含 `image-01.png`、真实的 `task.json` 和与其中任务 ID 对应的 MP4。需要沿用已存在的本地示例素材。CLI 程序实际位置变更后，可以用 `FASHION_CODEX_EXE` 覆盖配置。

## 执行链

浏览器 → 本机 Python 后端 → `codex exec` 显式调用 `$fashion-video` → 人工审核 → 分镜 → 素材检查和费用确认 → Skill 自带的 `scripts/seedance.py` 创建并查询任务 → 播放真实成片。

服务仅监听本机。Codex 文本任务禁用 Shell 和联网搜索。付费请求走固定执行脚本，每项任务仅提交一次。任务结果未知时检查原任务记录。有任务 ID 时可继续查询。

脚本、分镜与任务记录写入项目的 `output/fashion-workbench`。实际成片由 Seedance 执行脚本保存到项目的 `output` 和 `05_成果/成品库`。

## 初版验收

已通过浏览器验证商品图和参考视频两条路线、脚本审核、真实分镜生成、素材准备、付费确认和历史成片播放。本轮验收停在费用确认。
