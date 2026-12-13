' Launch the attendance script (it knows this staff member's setup). Fall back to the EXE.
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
exe = dir & "\AlmahyAttendance.exe"
ps1 = dir & "\AlmahyAttendance.ps1"
If fso.FileExists(ps1) Then
  sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & ps1 & """", 0, False
ElseIf fso.FileExists(exe) Then
  sh.Run """" & exe & """", 0, False
End If
