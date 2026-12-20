# Frequency 枝序

用于会议中同步查看共享材料、当前议题与讨论脉络的 Chrome 扩展和本机演示页。

![共享演示页，左边为产品走查文档，右边为当前议题、近期讨论与发言点阵](docs/overview.png)

**v0.3.0** 让中途加入的听众直接看到当前发言和前情。同一议题连续发言时显示上一句，返回已讨论的议题时带出当时最后一段。其他议题按最近讨论时间排列，各显示最新一句或提炼的要点，长内容可从下方点阵核对原话。这里的摘录可能包含提议和疑问，不能直接视为会议决议。

**v0.2.0** 保存最初跑通的本地转写、议题点阵、共享演示和单一捏合手势。[查看两版差异](https://github.com/Jinkeen/Frequency/compare/v0.2.0...v0.3.0)

## 从仓库启动

在仓库根目录运行 `python server.py`，用 Chrome 打开 [本机演示](http://127.0.0.1:18765/)。预览内置的产品走查和点阵只需 Python 标准库，无需下载语音和语言模型。开发环境使用 Windows、Python 3.12 和 Chrome 116 或更高版本。

实时识别使用独立的 `runtime/` 目录，模型、运行库和日志均保留在本机。配置步骤如下。

1. 在启动服务的 Python 环境执行 `python -m pip install sherpa-onnx==1.12.40`。也可以使用 `--target runtime/python` 单独安装。
2. 从 [SenseVoice 模型说明](https://k2-fsa.github.io/sherpa/onnx/sense-voice/pretrained.html) 取得 `sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17`。将 `model.int8.onnx` 和 `tokens.txt` 分别放到 `runtime/sensevoice.onnx` 和 `runtime/tokens.txt`。
3. 如需模型提炼要点，将 [Qwen2.5 1.5B Instruct GGUF](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/tree/main) 的 Q4_K_M 文件放到 `runtime/qwen.gguf`，把 [llama.cpp Windows 构建](https://github.com/ggml-org/llama.cpp/releases) 的 `llama-server.exe` 和配套 DLL 放进 `runtime/`。本机测试使用 b6612。未配置时使用原文摘录。
4. 重启服务，打开 [运行状态](http://127.0.0.1:18765/api/status) 查看 `speech` 和 `model`。当 `speech` 为 true 时可听讲和播放试讲。

手势识别所需的 MediaPipe 文件随项目提供，来源和许可见 [NOTICE](web/hand/NOTICE.txt)。试讲音频来自 `make_sample.py` 的合成示例，内置记录不包含真实会议。

## 使用

双击「打开枝序.cmd」启动本机服务，或直接打开 [议题点阵](http://127.0.0.1:18765/)。在 Chrome 的扩展管理页启用开发者模式，加载项目里的 `extension` 目录。已装过旧版的用户点扩展卡片上的重新加载。点工具栏的枝序图标，侧栏会与会议或共享文档并排显示。独立页面也可以直接试用。

只想自己看时，打开扩展侧栏即可。想让观众免安装观看时，先在独立演示页点「选择共享源」选择材料，再到会议软件里共享枝序这个标签页。左侧展示材料，右侧显示讨论进展。观众看到的是同一份共享画面，只有共享者可以操作页面。点「收起点阵」可暂时把整个主区留给材料，听讲仍会继续。

「播放试讲」使用一段约 48 秒的普通话产品走查录音，每次重新转写和归类。首页显示这段录音的实测结果和配套的示例文档。「开始听讲」使用本机麦克风。想用原文档的标题时，先在「议题清单」里每行粘贴一项。

点阵每行是一个议题，横向为从听讲开始计算的时间，每个点是一段发言。带外圈的点表示讲者在这句话附近提示了新问题。点选旧发言会固定显示原话，同时保留当前议题；点「回到现场」恢复跟随。关闭页面或侧栏会结束该实例的听讲，刷新会清空本次记录。

开启手势后，把张开的手放在一侧肩前，让拇指与食指原地捏合并松开。句中松开提示本句开始讨论新问题，两句话之间松开则提示下一句。议题清单、发言内容和手势共同决定发言归属。移动明显或跟踪中断会取消这次捏合。录音演示包含两次模拟捏合，分别位于停顿和发言中间，摄像头开启时以自己的动作练习。

语音识别使用本机 SenseVoice，Qwen 从转写中提炼标题并判断上下文关系，摄像头画面在本机用 MediaPipe 处理。会议侧栏和独立页面都是本机工具，目前各自维护听讲状态。

## 验证

用 Node.js 22.7 或更新版本运行 `node tests.mjs`，验证议题归类、前情、时间对齐和手势。浏览器测试需要先启动服务并加载两个模型，安装 Chrome、FFmpeg 和 Python 的 Playwright 包。执行 `python -m playwright install chromium` 准备扩展测试用浏览器。

运行 `python verify.py` 复播走查、检查首屏与历史回看并录制视频。可分别附加 `--layout` 验证共享演示，`--devices` 用虚拟设备检查麦克风与摄像头，`--extension` 验证扩展侧栏和设备通路。个人录屏、模型和日志不会纳入版本管理。

[TalkTraces 论文](https://doi.org/10.1145/3290605.3300807) · [AIR 论文](https://www.microsoft.com/en-us/research/publication/what-did-i-miss-in-meeting-review-using-multimodal-accelerated-instant-replay-air-conferencing/) · [SenseVoice](https://k2-fsa.github.io/sherpa/onnx/sense-voice/pretrained.html) · [Qwen 模型](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) · [llama.cpp](https://github.com/ggml-org/llama.cpp)
