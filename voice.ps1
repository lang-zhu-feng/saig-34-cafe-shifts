$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$zh=[System.Globalization.CultureInfo]::GetCultureInfo('zh-CN')
$engine=[System.Speech.Recognition.SpeechRecognitionEngine]::new($zh)
$stream=[IO.MemoryStream]::new([Convert]::FromBase64String([Console]::In.ReadToEnd()))
try {
 $g=[System.Speech.Recognition.GrammarBuilder]::new()
 $g.Culture=$zh
 $g.Append([System.Speech.Recognition.Choices]::new([string[]]('查班,打开培训,培训,选择第一项,选择第二项,提交培训,不提交培训,上岗,下岗,取消,确认,不要上岗,不要下岗,不上岗,不下岗,不要确认,不确认'.Split(','))))
 $engine.LoadGrammar([System.Speech.Recognition.Grammar]::new($g))
 $engine.SetInputToWaveStream($stream)
 $result=$engine.Recognize([TimeSpan]::FromSeconds(7))
 if($result){
  [Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($result.Text))+'|'+$result.Confidence.ToString([System.Globalization.CultureInfo]::InvariantCulture))
 }
} finally {
 $engine.Dispose()
 $stream.Dispose()
}
