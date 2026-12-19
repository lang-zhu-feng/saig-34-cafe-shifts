$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$s=[System.Speech.Synthesis.SpeechSynthesizer]::new()
$m=[IO.MemoryStream]::new()
try {
 $s.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::Female,[System.Speech.Synthesis.VoiceAge]::Adult,0,[System.Globalization.CultureInfo]::GetCultureInfo('zh-CN'))
 $format=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
 $s.SetOutputToWaveStream($m)
 $s.Speak([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())))
 $s.SetOutputToNull()
 [Console]::Out.Write([Convert]::ToBase64String($m.ToArray()))
} finally {
 $s.Dispose()
 $m.Dispose()
}


