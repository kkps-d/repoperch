$ErrorActionPreference = 'Stop'
# Ask the kernel for existing handles without creating, truncating or writing.
# Node's fs.access on Windows cannot check effective ACLs.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class ForketteAccess {
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern SafeFileHandle CreateFile(string path, uint access, uint share,
    IntPtr security, uint disposition, uint flags, IntPtr template);
  public static bool ReadOnly(string path) {
    foreach (uint right in new uint[]{1,2,4,0x40,0x10000,0x40000}) {
      using (var file = CreateFile(path, right, 7, IntPtr.Zero, 3, 0x02000000, IntPtr.Zero)) {
        int error = Marshal.GetLastWin32Error();
        if (right == 1 ? file.IsInvalid : (!file.IsInvalid || (error != 5 && error != 19))) return false;
      }
    }
    return true;
  }
}
'@
foreach ($path in (ConvertFrom-Json $env:FORKETTE_PROBE)) {
  if (-not [ForketteAccess]::ReadOnly($path)) { exit 1 }
}
