# Frequency 枝序

用于会议中同步查看共享材料、当前议题与讨论脉络的 Chrome 扩展和本机演示页。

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

在会议软件里使用扩展时，像平常一样共享 PPT 或浏览器标签页，枝序在旁边显示点阵。在独立演示页，左侧是共享内容，右侧是讨论脉络。点「选择共享源」可在左侧预览自己的窗口、标签页或屏幕。想让观众同时看到共享内容和点阵，在会议软件里共享枝序这个标签页。点「收起点阵」可暂时把整个主区留给材料，听讲仍会继续。

「播放试讲」使用一段约 48 秒的普通话产品走查录音，每次重新转写和归类。首页显示这段录音的实测结果和配套的示例文档。「开始听讲」使用本机麦克风。想用原文档的标题时，先在「议题清单」里每行粘贴一项。

点阵每行是一个议题，横向为从听讲开始计算的时间，每个点是一段发言。带外圈的点表示讲者在这句话附近提示了新问题。点选旧发言会固定显示原话，同时保留当前议题；点「回到现场」恢复跟随。关闭页面或侧栏会结束该实例的听讲，刷新会清空本次记录。

开启手势后，把张开的手放在一侧肩前，让拇指与食指原地捏合并松开。句中松开提示本句开始讨论新问题，两句话之间松开则提示下一句。议题清单、发言内容和手势共同决定发言归属。移动明显或跟踪中断会取消这次捏合。录音演示包含两次模拟捏合，分别位于停顿和发言中间，摄像头开启时以自己的动作练习。

语音识别使用本机 SenseVoice，Qwen 从转写中提炼标题并判断上下文关系，摄像头画面在本机用 MediaPipe 处理。会议侧栏和独立页面都是本机工具，目前各自维护听讲状态。

用 `node tests.mjs` 验证时间对齐和手势，用 `python verify.py` 验证实际试讲并录制视频。`--devices` 使用虚拟设备检查麦克风与摄像头，`--extension` 验证扩展侧栏配置和侧栏页面的设备通路。

[TalkTraces 论文](https://doi.org/10.1145/3290605.3300807) · [AIR 论文](https://www.microsoft.com/en-us/research/publication/what-did-i-miss-in-meeting-review-using-multimodal-accelerated-instant-replay-air-conferencing/) · [SenseVoice](https://k2-fsa.github.io/sherpa/onnx/sense-voice/pretrained.html) · [Qwen 模型](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) · [llama.cpp](https://github.com/ggml-org/llama.cpp)
