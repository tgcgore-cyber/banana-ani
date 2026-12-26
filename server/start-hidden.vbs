' Starts the Banana Ani update server without a console window.
' Usage: wscript.exe //B //NoLogo start-hidden.vbs "<node.exe>" "<server\update-server.mjs>" [args...]
Option Explicit
Dim sh, nodeExe, scriptPath, cmd, i, arg
Set sh = CreateObject("WScript.Shell")
If WScript.Arguments.Count < 2 Then
  WScript.Quit 2
End If
nodeExe = WScript.Arguments(0)
scriptPath = WScript.Arguments(1)
cmd = Chr(34) & nodeExe & Chr(34) & " " & Chr(34) & scriptPath & Chr(34)
For i = 2 To WScript.Arguments.Count - 1
  arg = Replace(WScript.Arguments(i), Chr(34), Chr(34) & Chr(34))
  cmd = cmd & " " & Chr(34) & arg & Chr(34)
Next
' 0 = hidden window; False = do not wait for the process to exit
sh.Run cmd, 0, False
