; Custom NSIS rules for VeloxDesk Windows installer & uninstaller.
; Adds a Windows Firewall allow rule for Private/Domain networks when installed
; with elevation, and removes it cleanly on uninstall.

!macro customInstall
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="VeloxDesk Remote Desktop"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="VeloxDesk Remote Desktop" dir=in action=allow program="$INSTDIR\VeloxDesk.exe" enable=yes profile=private,domain'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="VeloxDesk Remote Desktop (TCP 47890)" dir=in action=allow protocol=TCP localport=47890 enable=yes profile=private,domain'
!macroend

!macro customUnInstall
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="VeloxDesk Remote Desktop"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="VeloxDesk Remote Desktop (TCP 47890)"'
!macroend
