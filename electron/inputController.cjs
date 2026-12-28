const { spawn } = require('child_process');

const CODE_TO_VK = {
  Backspace: 0x08,
  Tab: 0x09,
  Enter: 0x0d,
  NumpadEnter: 0x0d,
  ShiftLeft: 0x10,
  ShiftRight: 0x10,
  ControlLeft: 0x11,
  ControlRight: 0x11,
  AltLeft: 0x12,
  AltRight: 0x12,
  Pause: 0x13,
  CapsLock: 0x14,
  Escape: 0x1b,
  Space: 0x20,
  PageUp: 0x21,
  PageDown: 0x22,
  End: 0x23,
  Home: 0x24,
  ArrowLeft: 0x25,
  ArrowUp: 0x26,
  ArrowRight: 0x27,
  ArrowDown: 0x28,
  PrintScreen: 0x2c,
  Insert: 0x2d,
  Delete: 0x2e,
  MetaLeft: 0x5b,
  MetaRight: 0x5c,
  Semicolon: 0xba,
  Equal: 0xbb,
  Comma: 0xbc,
  Minus: 0xbd,
  Period: 0xbe,
  Slash: 0xbf,
  Backquote: 0xc0,
  BracketLeft: 0xdb,
  Backslash: 0xdc,
  BracketRight: 0xdd,
  Quote: 0xde,
  Numpad0: 0x60,
  Numpad1: 0x61,
  Numpad2: 0x62,
  Numpad3: 0x63,
  Numpad4: 0x64,
  Numpad5: 0x65,
  Numpad6: 0x66,
  Numpad7: 0x67,
  Numpad8: 0x68,
  Numpad9: 0x69,
  NumpadMultiply: 0x6a,
  NumpadAdd: 0x6b,
  NumpadSubtract: 0x6d,
  NumpadDecimal: 0x6e,
  NumpadDivide: 0x6f,
};

for (let i = 0; i < 26; i++) {
  CODE_TO_VK[`Key${String.fromCharCode(65 + i)}`] = 65 + i;
}
for (let i = 0; i <= 9; i++) {
  CODE_TO_VK[`Digit${i}`] = 48 + i;
}
for (let i = 1; i <= 12; i++) {
  CODE_TO_VK[`F${i}`] = 0x70 + (i - 1);
}

const EXTENDED_CODES = new Set([
  'ArrowLeft',
  'ArrowUp',
  'ArrowRight',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Insert',
  'Delete',
  'MetaLeft',
  'MetaRight',
  'ControlRight',
  'AltRight',
  'PrintScreen',
  'NumpadEnter',
  'NumpadDivide',
]);

const PS_SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class Win32Input {
    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll")]
    public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    [StructLayout(LayoutKind.Sequential)]
    public struct INPUT {
        public uint type;
        public INPUTUNION u;
    }

    [StructLayout(LayoutKind.Explicit)]
    public struct INPUTUNION {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT {
        public int dx;
        public int dy;
        public uint mouseData;
        public uint dwFlags;
        public uint time;
        public UIntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct KEYBDINPUT {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public UIntPtr dwExtraInfo;
    }

    [DllImport("user32.dll", SetLastError = true)]
    public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    public static void SendUnicodeText(string text) {
        if (string.IsNullOrEmpty(text)) return;
        int size = Marshal.SizeOf(typeof(INPUT));
        foreach (char ch in text) {
            INPUT[] inputs = new INPUT[2];
            inputs[0].type = 1;
            inputs[0].u.ki.wVk = 0;
            inputs[0].u.ki.wScan = (ushort)ch;
            inputs[0].u.ki.dwFlags = 0x0004;
            inputs[1].type = 1;
            inputs[1].u.ki.wVk = 0;
            inputs[1].u.ki.wScan = (ushort)ch;
            inputs[1].u.ki.dwFlags = 0x0004 | 0x0002;
            SendInput(2, inputs, size);
        }
    }

    public const uint MOUSEEVENTF_LEFTDOWN   = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP     = 0x0004;
    public const uint MOUSEEVENTF_RIGHTDOWN  = 0x0008;
    public const uint MOUSEEVENTF_RIGHTUP    = 0x0010;
    public const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    public const uint MOUSEEVENTF_MIDDLEUP   = 0x0040;
    public const uint MOUSEEVENTF_WHEEL      = 0x0800;
    public const uint MOUSEEVENTF_HWHEEL     = 0x1000;
    public const uint KEYEVENTF_EXTENDEDKEY  = 0x0001;
    public const uint KEYEVENTF_KEYUP        = 0x0002;
}
"@
[Win32Input]::SetProcessDPIAware() | Out-Null
while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $parts = $line.Split(' ')
    switch ($parts[0]) {
        'M' {
            if ($parts.Length -ge 3) {
                [Win32Input]::SetCursorPos([int]$parts[1], [int]$parts[2]) | Out-Null
            }
        }
        'D' {
            $b = $parts[1]
            if ($b -eq '0') { [Win32Input]::mouse_event([Win32Input]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero) }
            elseif ($b -eq '2') { [Win32Input]::mouse_event([Win32Input]::MOUSEEVENTF_RIGHTDOWN, 0, 0, 0, [UIntPtr]::Zero) }
            elseif ($b -eq '1') { [Win32Input]::mouse_event([Win32Input]::MOUSEEVENTF_MIDDLEDOWN, 0, 0, 0, [UIntPtr]::Zero) }
        }
        'U' {
            $b = $parts[1]
            if ($b -eq '0') { [Win32Input]::mouse_event([Win32Input]::MOUSEEVENTF_LEFTUP, 0, 0, 0, [UIntPtr]::Zero) }
            elseif ($b -eq '2') { [Win32Input]::mouse_event([Win32Input]::MOUSEEVENTF_RIGHTUP, 0, 0, 0, [UIntPtr]::Zero) }
            elseif ($b -eq '1') { [Win32Input]::mouse_event([Win32Input]::MOUSEEVENTF_MIDDLEUP, 0, 0, 0, [UIntPtr]::Zero) }
        }
        'W' {
            if ($parts.Length -ge 2) {
                [Win32Input]::mouse_event([Win32Input]::MOUSEEVENTF_WHEEL, 0, 0, [int]$parts[1], [UIntPtr]::Zero)
            }
        }
        'H' {
            if ($parts.Length -ge 2) {
                [Win32Input]::mouse_event([Win32Input]::MOUSEEVENTF_HWHEEL, 0, 0, [int]$parts[1], [UIntPtr]::Zero)
            }
        }
        'K' {
            if ($parts.Length -ge 3) {
                $vk = [byte][int]$parts[1]
                $isDown = $parts[2] -eq '1'
                $isExt = ($parts.Length -ge 4 -and $parts[3] -eq '1')
                $flags = [uint32]0
                if ($isExt) { $flags = $flags -bor [Win32Input]::KEYEVENTF_EXTENDEDKEY }
                if (-not $isDown) { $flags = $flags -bor [Win32Input]::KEYEVENTF_KEYUP }
                [Win32Input]::keybd_event($vk, 0, $flags, [UIntPtr]::Zero)
            }
        }
        'T' {
            if ($parts.Length -ge 2) {
                $txt = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($parts[1]))
                [Win32Input]::SendUnicodeText($txt)
            }
        }
    }
}
`;

class InputController {
  constructor() {
    this.proc = null;
    this.pressedKeys = new Map(); // vk -> isExtended
    this.pressedButtons = new Set();
  }

  ensureStarted() {
    if (process.platform !== 'win32') return false;
    if (this.proc && !this.proc.killed) return true;

    const encoded = Buffer.from(PS_SCRIPT, 'utf16le').toString('base64');
    this.proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      {
        stdio: ['pipe', 'ignore', 'ignore'],
        windowsHide: true,
      }
    );

    this.proc.on('exit', () => {
      this.proc = null;
    });
    this.proc.on('error', () => {
      this.proc = null;
    });

    return true;
  }

  sendLine(line) {
    if (!this.ensureStarted() || !this.proc?.stdin?.writable) return;
    this.proc.stdin.write(`${line}\n`);
  }

  handleEvent(evt, bounds) {
    if (!evt || typeof evt !== 'object') return;
    const displayBounds = bounds || { x: 0, y: 0, width: 1920, height: 1080 };

    if (evt.kind === 'mousemove') {
      const nx = Math.min(1, Math.max(0, Number(evt.nx) || 0));
      const ny = Math.min(1, Math.max(0, Number(evt.ny) || 0));
      const absX = Math.round(displayBounds.x + nx * displayBounds.width);
      const absY = Math.round(displayBounds.y + ny * displayBounds.height);
      this.sendLine(`M ${absX} ${absY}`);
    } else if (evt.kind === 'mousedown') {
      if (typeof evt.nx === 'number' && typeof evt.ny === 'number') {
        const nx = Math.min(1, Math.max(0, evt.nx));
        const ny = Math.min(1, Math.max(0, evt.ny));
        const absX = Math.round(displayBounds.x + nx * displayBounds.width);
        const absY = Math.round(displayBounds.y + ny * displayBounds.height);
        this.sendLine(`M ${absX} ${absY}`);
      }
      const btn = [0, 1, 2].includes(evt.button) ? evt.button : 0;
      this.pressedButtons.add(btn);
      this.sendLine(`D ${btn}`);
    } else if (evt.kind === 'mouseup') {
      const btn = [0, 1, 2].includes(evt.button) ? evt.button : 0;
      this.pressedButtons.delete(btn);
      this.sendLine(`U ${btn}`);
    } else if (evt.kind === 'wheel') {
      const rawDeltaY = Number(evt.deltaY) || 0;
      if (rawDeltaY !== 0) {
        const scaled = Math.round(Math.max(-600, Math.min(600, -rawDeltaY)));
        const wheelAmount = scaled !== 0 ? scaled : rawDeltaY > 0 ? -120 : 120;
        this.sendLine(`W ${wheelAmount}`);
      }
      const rawDeltaX = Number(evt.deltaX) || 0;
      if (rawDeltaX !== 0) {
        const scaledX = Math.round(Math.max(-600, Math.min(600, rawDeltaX)));
        const wheelX = scaledX !== 0 ? scaledX : rawDeltaX > 0 ? 120 : -120;
        this.sendLine(`H ${wheelX}`);
      }
    } else if (evt.kind === 'keydown' || evt.kind === 'keyup') {
      const vk = CODE_TO_VK[evt.code] || (Number.isInteger(evt.keyCode) ? evt.keyCode : 0);
      if (vk > 0 && vk < 255) {
        const isExt = EXTENDED_CODES.has(evt.code) ? 1 : 0;
        if (evt.kind === 'keydown') {
          this.pressedKeys.set(vk, isExt);
        } else {
          this.pressedKeys.delete(vk);
        }
        this.sendLine(`K ${vk} ${evt.kind === 'keydown' ? 1 : 0} ${isExt}`);
      }
    } else if (evt.kind === 'release-all') {
      this.releaseAll();
    } else if (evt.kind === 'text' && typeof evt.text === 'string' && evt.text.length > 0) {
      const encoded = Buffer.from(evt.text, 'utf8').toString('base64');
      this.sendLine(`T ${encoded}`);
    }
  }

  releaseAll() {
    for (const [vk, isExt] of this.pressedKeys.entries()) {
      this.sendLine(`K ${vk} 0 ${isExt ? 1 : 0}`);
    }
    this.pressedKeys.clear();
    for (const btn of this.pressedButtons) {
      this.sendLine(`U ${btn}`);
    }
    this.pressedButtons.clear();
  }

  dispose() {
    this.releaseAll();
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.stdin.end();
        this.proc.kill();
      } catch {
        // Ignore cleanup errors
      }
      this.proc = null;
    }
  }
}

module.exports = { InputController, CODE_TO_VK, EXTENDED_CODES };
