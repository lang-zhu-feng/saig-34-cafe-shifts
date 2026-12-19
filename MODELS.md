# 语音组件与模型说明

## 业务算法

排班使用本地增广路径匹配、固定岗位和可用时段约束。培训判分、请假审批、命令映射及工时计算采用确定性规则。没有调用在线模型、DeepSeek、第三方语音 API 或远程存储。无需 API 密钥或独立下载模型权重，运行时无需连接外网。

## 可选 Windows 本地中文语音

| 项目 | 本机核验与用途 |
|---|---|
| 提供方 | Microsoft，Windows 桌面语音组件 |
| 识别 | 本机枚举的识别器为 MS-2052-80-DESK，语言 zh-CN。使用 System.Speech 程序集 4.0.0.0。这是程序集版本，底层声学模型版本未独立公开核验。 |
| 合成 | 验收脚本 audio-fixture.ps1 按中文、女性、成人条件选择本机声音。本机枚举到 Microsoft Huihui Desktop 中文语音。业务操作无需语音合成。 |
| 位置 | 系统管理的语言组件和 .NET Framework 程序集。asr.cjs 调用 Windows PowerShell，voice.ps1 指定 zh-CN 和允许的短句。无工程内模型目录或独立权重文件。 |
| 授权 | 按设备所用 Windows 版本和组件的适用 Microsoft 许可使用。项目不包含、复制或再分发 Microsoft 识别器、合成声音或权重。 |

[Microsoft 桌面语音接口](https://learn.microsoft.com/en-us/dotnet/api/system.speech.recognition) · [语音识别引擎](https://learn.microsoft.com/en-us/dotnet/api/system.speech.recognition.speechrecognitionengine.-ctor?view=netframework-4.8.1) · [Windows 语言组件安装](https://support.microsoft.com/zh-cn/windows/hardware/input-devices/manage-the-language-and-keyboard-input-layout-settings-in-windows) · [Microsoft 许可查询](https://www.microsoft.com/en-us/useterms)

如需安装，按微软说明在 Windows 设置的「时间和语言」中查看简体中文语言选项，安装可用的基础语音识别。复测还需文本转语音组件。可用性取决于系统版本与语言包。请在 Windows PowerShell 中核实桌面引擎，系统在线听写功能可用不能证明本机已有兼容识别器。

```powershell
Add-Type -AssemblyName System.Speech
[System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | Select-Object Name,Culture
[System.Speech.Recognition.SpeechRecognitionEngine].Assembly.GetName().Version.ToString()
```

浏览器经主动同意后请求麦克风，MediaRecorder 录制，Web Audio 转为 16 kHz 单声道 PCM，交给本机服务内存处理，音频不存档。命令需匹配指定词表且识别置信度至少为 0.72。低置信度、静音、权限拒绝、超时和识别器不可用时保留按钮和键盘。上下岗各需二次确认。实际麦克风识别率、环境噪声和真人读屏体验另行现场核验。
