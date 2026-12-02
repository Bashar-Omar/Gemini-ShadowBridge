Option Explicit
Dim shell, fs, folder, result
Set shell = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
folder = fs.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = folder
On Error Resume Next
result = shell.Run("node.exe src\launcher\main.ts", 0, True)
If Err.Number <> 0 Or result <> 0 Then
  MsgBox "ShadowBridge could not start. Open the project folder and run npm run launch:local to inspect the error. Startup logs are kept in the private data directory.", 16, "ShadowBridge"
Else
  CreateObject("Shell.Application").ShellExecute "http://127.0.0.1:4317/", "", "", "open", 1
End If
