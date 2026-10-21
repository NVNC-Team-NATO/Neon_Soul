param(
  [Parameter(Mandatory = $true)][string]$Handle,
  [Parameter(Mandatory = $true)][int]$OwnerProcessId,
  [int]$PollMilliseconds = 350
)
$ErrorActionPreference = 'Stop'
try {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NeonPetOcclusion {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect rect);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint command);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint process);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attribute, out int value, int size);
  public static void PhysicalCoordinates() {
    try { SetThreadDpiAwarenessContext(new IntPtr(-4)); }
    catch (EntryPointNotFoundException) { SetProcessDPIAware(); }
  }
  public static bool Covered(long handle, uint ownProcess) {
    IntPtr target = new IntPtr(handle);
    if (!IsWindow(target)) throw new InvalidOperationException("Missing pet window");
    if (IsIconic(target)) return true;
    Rect pet;
    if (!GetWindowRect(target, out pet)) throw new InvalidOperationException("Missing pet bounds");
    IntPtr candidate = GetWindow(target, 3); // GW_HWNDPREV: windows above the pet in Z order.
    for (int index = 0; candidate != IntPtr.Zero && index < 4096; index++) {
      uint owner;
      GetWindowThreadProcessId(candidate, out owner);
      if (owner != ownProcess && IsWindowVisible(candidate) && !IsIconic(candidate)) {
        int cloaked = 0;
        try { DwmGetWindowAttribute(candidate, 14, out cloaked, 4); } catch (DllNotFoundException) { }
        Rect other;
        if (cloaked == 0 && GetWindowRect(candidate, out other)) {
          int width = Math.Min(pet.Right, other.Right) - Math.Max(pet.Left, other.Left);
          int height = Math.Min(pet.Bottom, other.Bottom) - Math.Max(pet.Top, other.Top);
          if (width > 8 && height > 8) return true;
        }
      }
      candidate = GetWindow(candidate, 3);
    }
    return false;
  }
}
'@
  [NeonPetOcclusion]::PhysicalCoordinates()
  $petNativeHandle = [long]::Parse($Handle)
  $lastCovered = $null
  while (Get-Process -Id $OwnerProcessId -ErrorAction SilentlyContinue) {
    $covered = [NeonPetOcclusion]::Covered($petNativeHandle, [uint32]$OwnerProcessId)
    if ($null -eq $lastCovered -or $covered -ne $lastCovered) {
      [Console]::WriteLine($(if ($covered) { '1' } else { '0' }))
      $lastCovered = $covered
    }
    Start-Sleep -Milliseconds $PollMilliseconds
  }
} catch {
  [Console]::WriteLine('error')
  exit 1
}
