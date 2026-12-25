from pathlib import Path
import shutil
root = Path('source/NOTEMETQ')

def replace(path, old, new):
    p = root / path
    s = p.read_text(encoding='utf-8')
    if old not in s:
        raise SystemExit(f'Expected source section not found: {path}')
    p.write_text(s.replace(old, new, 1), encoding='utf-8')

app = root / 'src/NOTEMETQ.Spatial/App.cs'
s = app.read_text(encoding='utf-8')
if 'using NOTEMETQ.Spatial.Identity;' not in s:
    s = s.replace('using NOTEMETQ.Shell.Render;', 'using NOTEMETQ.Shell.Render;\nusing NOTEMETQ.Spatial.Identity;', 1)
if 'using Screen = NOTEMETQ.Shell.Screen;' not in s:
    s = s.replace('using NOTEMETQ.Shell;', 'using NOTEMETQ.Shell;\nusing Screen = NOTEMETQ.Shell.Screen;', 1)
old_main = '''    public static int Main(string[] args)
    {
        if (args.Any(a => !a.StartsWith('-'))) AttachConsole(-1);
        try { return App.Run(args); } catch (TimeoutException) when (args.Any(a => !a.StartsWith('-'))) { Console.WriteLine("The prototype isn't answering yet."); return 3; } catch (Exception e) { Log.Error("fatal", e); return 1; } finally { Log.Finish(); }
    }'''
new_main = '''    public static int Main(string[] args)
    {
        if (args.Any(a => !a.StartsWith('-'))) AttachConsole(-1);
        try
        {
            // The first interactive launch must finish the personal card before the assistant opens.
            // Existing command-line control calls remain non-interactive and unchanged.
            if (!args.Any(a => !a.StartsWith('-')) && !CardWizard.EnsureCreated()) return 0;
            return App.Run(args);
        }
        catch (TimeoutException) when (args.Any(a => !a.StartsWith('-'))) { Console.WriteLine("The prototype isn't answering yet."); return 3; }
        catch (Exception e) { Log.Error("fatal", e); return 1; }
        finally { Log.Finish(); }
    }'''
if old_main not in s:
    raise SystemExit('Expected Windows application entry point not found.')
app.write_text(s.replace(old_main, new_main, 1), encoding='utf-8')

replace('src/NOTEMETQ.Spatial/NOTEMETQ.Spatial.csproj',
        '<OutputType>WinExe</OutputType>',
        '<OutputType>WinExe</OutputType>\n    <UseWindowsForms>true</UseWindowsForms>')
replace('src/NOTEMETQ.Spatial/NOTEMETQ.Spatial.csproj',
        '<PackageReference Include="Vortice.XAudio2" Version="3.*" />',
        '<PackageReference Include="Vortice.XAudio2" Version="3.*" />\n    <PackageReference Include="QRCoder" Version="1.*" />')
replace('Directory.Build.props',
        '<Company>PROJECT NOTEMETQ</Company>',
        '<Company>NOTQSHO</Company>\n    <Authors>Yatharth Shrivastava (NOTEMETQ)</Authors>\n    <Copyright>© 2026 NOTQSHO. All rights reserved.</Copyright>')
replace('src/NOTEMETQ.Control/Setup.cs',
        'Put(Text("This is a fan-named project. It is not connected with, or approved by, the makers of any anime, film or game.", 15, Mist).Gap(t: 24)); return Task.CompletedTask;',
        'Put(Row("Developer", null, Text("Yatharth Shrivastava (NOTEMETQ)", 16, Mist)), Row("Organization", null, Text("NOTQSHO", 16, Mist)), Text("Your personal identity card is created on first launch and stored on this PC. The QR on its back opens its digital version on the NOTEMETQ website.", 15, Mist).Gap(t: 24)); return Task.CompletedTask;')
replace('src/NOTEMETQ.Setup/Setup.cs',
        '[assembly: AssemblyProduct("NOTEMETQ")]',
        '[assembly: AssemblyProduct("NOTEMETQ")]\n[assembly: AssemblyCompany("NOTQSHO")]\n[assembly: AssemblyCopyright("© 2026 NOTQSHO. All rights reserved.")]')
readme = root / 'README.md'
text = readme.read_text(encoding='utf-8')
if '## Personal identity card' not in text:
    text += '''\n\n## Personal identity card\n\nOn the first interactive launch, NOTEMETQ asks you to create a personal card with your name, age, hobby, school or institution, and zodiac sign. The reverse side captures a hand-drawn signature and creates a QR code that opens the matching digital card on the official NOTEMETQ website. You can print both sides before continuing into the existing assistant. The card is stored locally at %LOCALAPPDATA%\\NOTEMETQ\\identity-card.json; its QR encodes the card details and signature in the link, so anyone who scans or receives that link can view them.\n\n**Developer:** Yatharth Shrivastava (NOTEMETQ)  \n**Organization:** NOTQSHO\n'''
    readme.write_text(text, encoding='utf-8')
card_target = root / 'src/NOTEMETQ.Spatial/Identity/CardWizard.cs'
card_target.parent.mkdir(parents=True, exist_ok=True)
shutil.copy2(Path('patches/CardWizard.cs'), card_target)
print('Applied NOTEMETQ branding and first-launch card wizard patches.')

# Apply adaptive runtime tuning to the Windows application.
performance_source = Path("patches/PerformanceProfile.cs")
performance_target = root / "src/NOTEMETQ.Spatial/Performance/PerformanceProfile.cs"
performance_target.parent.mkdir(parents=True, exist_ok=True)
shutil.copy2(performance_source, performance_target)

app = root / "src/NOTEMETQ.Spatial/App.cs"
app_text = app.read_text(encoding="utf-8")
if "using NOTEMETQ.Spatial.Performance;" not in app_text:
    app_text = app_text.replace("using NOTEMETQ.Spatial.Identity;", "using NOTEMETQ.Spatial.Identity;\nusing NOTEMETQ.Spatial.Performance;", 1)
if "PerformanceProfile.Apply();" not in app_text:
    app_text = app_text.replace(
        "if (!args.Any(a => !a.StartsWith('-')) && !CardWizard.EnsureCreated()) return 0;",
        "PerformanceProfile.Apply();\n            if (!args.Any(a => !a.StartsWith('-')) && !CardWizard.EnsureCreated()) return 0;",
        1
    )
if "using NOTEMETQ.Spatial.Performance;" not in app_text or "PerformanceProfile.Apply();" not in app_text:
    raise SystemExit("Adaptive performance startup hook could not be applied safely.")
app_text = app_text.replace(
    "Priority = ThreadPriority.AboveNormal",
    'Priority = PerformanceProfile.Current == "low" ? ThreadPriority.Normal : ThreadPriority.AboveNormal',
    1
)
if "PerformanceProfile.Current == \"low\" ? ThreadPriority.Normal" not in app_text:
    raise SystemExit("Adaptive render-thread priority could not be applied safely.")
app.write_text(app_text, encoding="utf-8")

 
# Conservative low-PC rendering and core recovery.
def patch_once(path, old, new):
    target = root / path
    source = target.read_text(encoding="utf-8")
    if old not in source:
        raise SystemExit(f"Expected performance section not found: {path}: {old[:90]!r}")
    target.write_text(source.replace(old, new, 1), encoding="utf-8")

patch_once("src/NOTEMETQ.Spatial/Engine.cs", "using NOTEMETQ.Shell.Render;", "using NOTEMETQ.Shell.Render;\nusing NOTEMETQ.Spatial.Performance;")
patch_once("src/NOTEMETQ.Spatial/Engine.cs", "readonly ID3D11Texture2D _ms, _hdr, _zt;", "readonly ID3D11Texture2D _ms, _hdr, _zt; readonly int _rw, _rh, _samples;")
patch_once("src/NOTEMETQ.Spatial/Engine.cs", "W = w; H = h; D3D11.D3D11CreateDevice", 'W = w; H = h; var low = PerformanceProfile.Current == "low"; _rw = low ? Math.Max(640, (int)(w * .62f)) : w; _rh = low ? Math.Max(360, (int)(h * .62f)) : h; _samples = low ? 1 : 4; Bloom = low ? 0f : .85f; D3D11.D3D11CreateDevice')
patch_once("src/NOTEMETQ.Spatial/Engine.cs", "MultisampleEnable = true, DepthClipEnable = false", "MultisampleEnable = _samples > 1, DepthClipEnable = false")
patch_once("src/NOTEMETQ.Spatial/Engine.cs", "_ms = Tex(w, h, Format.R16G16B16A16_Float, 4, BindFlags.RenderTarget);", "_ms = Tex(_rw, _rh, Format.R16G16B16A16_Float, _samples, BindFlags.RenderTarget);")
patch_once("src/NOTEMETQ.Spatial/Engine.cs", "_zt = Tex(w, h, Format.D32_Float, 4, BindFlags.DepthStencil);", "_zt = Tex(_rw, _rh, Format.D32_Float, _samples, BindFlags.DepthStencil);")
patch_once("src/NOTEMETQ.Spatial/Engine.cs", "_hdr = Tex(w, h, Format.R16G16B16A16_Float, 1, BindFlags.RenderTarget | BindFlags.ShaderResource);", "_hdr = Tex(_rw, _rh, Format.R16G16B16A16_Float, 1, BindFlags.RenderTarget | BindFlags.ShaderResource);")
patch_once("src/NOTEMETQ.Spatial/Engine.cs", "_mip = [.. Enumerable.Range(1, 5).Select(i => { var t = Tex(w >> i, h >> i, Format.R11G11B10_Float, 1, BindFlags.RenderTarget | BindFlags.ShaderResource); return (t, D.CreateRenderTargetView(t), D.CreateShaderResourceView(t), w >> i, h >> i); })];", "_mip = [.. Enumerable.Range(1, low ? 3 : 5).Select(i => { var mw = Math.Max(1, _rw >> i); var mh = Math.Max(1, _rh >> i); var t = Tex(mw, mh, Format.R11G11B10_Float, 1, BindFlags.RenderTarget | BindFlags.ShaderResource); return (t, D.CreateRenderTargetView(t), D.CreateShaderResourceView(t), mw, mh); })];")
patch_once("src/NOTEMETQ.Spatial/Engine.cs", "_c.RSSetViewport(0, 0, W, H);", "_c.RSSetViewport(0, 0, _rw, _rh);")
patch_once("src/NOTEMETQ.Spatial/Engine.cs", "_c.ResolveSubresource(_hdr, 0, _ms, 0, Format.R16G16B16A16_Float);", "if (_samples > 1) _c.ResolveSubresource(_hdr, 0, _ms, 0, Format.R16G16B16A16_Float); else _c.CopyResource(_hdr, _ms);")

patch_once("src/NOTEMETQ.Spatial/App.cs", "await Task.Delay(450); n++;", 'await Task.Delay(PerformanceProfile.Current == "low" ? 1000 : 450); n++;')
patch_once("src/NOTEMETQ.Spatial/App.cs", "if (!_unseen && rects.Length > 0 && rects.Length == ids.Length)", 'if (!_unseen && rects.Length > 0 && rects.Length == ids.Length && (PerformanceProfile.Current != "low" || n % 4 == 0))')
old = '''var exe = Path.Combine(AppContext.BaseDirectory, "NOTEMETQCore.exe"); if (!File.Exists(exe)) exe = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "app", "NOTEMETQCore.exe")); if (!File.Exists(exe) || Environment.GetEnvironmentVariable("NOTEMETQ_NO_SPAWN") != null) return;
        try { Process.Start(new ProcessStartInfo(exe) { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetDirectoryName(exe) }); Log.Info("started the core"); } catch (Exception e) { Log.Error("start core", e); }'''
new = '''var exe = Path.Combine(AppContext.BaseDirectory, "NOTEMETQCore.exe"); if (!File.Exists(exe)) exe = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "app", "NOTEMETQCore.exe")); if (Environment.GetEnvironmentVariable("NOTEMETQ_NO_SPAWN") != null) return;
        if (!File.Exists(exe)) { Log.Error("start core", new FileNotFoundException("NOTEMETQCore.exe was not found beside the installed app.", exe)); return; }
        try { foreach (var running in Process.GetProcessesByName("NOTEMETQCore")) { using (running) if (!running.HasExited) return; } Process.Start(new ProcessStartInfo(exe) { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetDirectoryName(exe) }); Log.Info("started the core"); } catch (Exception e) { Log.Error("start core", e); }'''
patch_once("src/NOTEMETQ.Spatial/App.cs", old, new)

patch_once("src/NOTEMETQ.Core/Wire/Pipe.cs", "if (!IsConnected) { try { await Connect(1500); miss = 0; } catch (Exception) { if (miss++ % 20 == 1) whenMissing?.Invoke(); } }", "if (!IsConnected) { try { await Connect(1500); miss = 0; } catch (Exception) { miss++; if (miss == 1 || miss % 8 == 0) whenMissing?.Invoke(); } }")
patch_once("src/NOTEMETQ.Core/Wire/Pipe.cs", "return await t.Task.WaitAsync(TimeSpan.FromMilliseconds(ms));", "try { return await t.Task.WaitAsync(TimeSpan.FromMilliseconds(ms)); } catch { _wait.TryRemove(id, out _); throw; }")
print("Applied low-resource rendering, reduced sensor polling, and core auto-recovery patches.")


# Expose the adaptive graphics profile in Settings and add a desktop Studio entry.
patch_once(
    "src/NOTEMETQ.Control/Setup.cs",
    "    static string Gb(double n) => n >= 1e9 ? $\"{n / 1e9:0.0} GB\" : $\"{n / 1e6:0} MB\";",
    """    static string Gb(double n) => n >= 1e9 ? $"{n / 1e9:0.0} GB" : $"{n / 1e6:0} MB";
    static string VisualMode()
    {
        try
        {
            var path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NOTEMETQ", "performance.json");
            if (File.Exists(path))
            {
                using var doc = JsonDocument.Parse(File.ReadAllText(path));
                var mode = doc.RootElement.GetProperty("mode").GetString();
                if (mode is "auto" or "low" or "balanced" or "high") return mode;
            }
        }
        catch { }
        return "auto";
    }
    static Task SaveVisualMode(string mode)
    {
        var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NOTEMETQ");
        Directory.CreateDirectory(folder);
        File.WriteAllText(Path.Combine(folder, "performance.json"), JsonSerializer.Serialize(new { mode }));
        Say?.Invoke("Saved. Restart NOTEMETQ to apply the graphics profile.");
        return Task.CompletedTask;
    }"""
)
patch_once(
    "src/NOTEMETQ.Control/Setup.cs",
    '        Put(Row("Use of this PC"',
    '        Put(Row("Visual performance", "Low mode uses reduced render resolution, single-sample graphics and no bloom. Restart after changing.", Pick("Visual performance", [("auto", "Automatic"), ("low", "Low PC"), ("balanced", "Balanced"), ("high", "High quality")], VisualMode(), SaveVisualMode)));' + "\n        Put(Row(\"Use of this PC\""
)
patch_once(
    "src/NOTEMETQ.Control/Setup.cs",
    'Row("Your data", "Memory, tasks, keys and logs. It stays on this PC.",',
    'Row("Coding Studio", "Create websites, Windows and Android projects, export ZIPs and build with GitHub Actions.", Do("Open Studio", () => { Web("https://notemetq-portal.onrender.com/studio.html"); return Task.CompletedTask; })), Row("Your data", "Memory, tasks, keys and logs. It stays on this PC.",'
)

# Startup resilience: fall back to Microsoft's software D3D11 driver when a vendor GPU driver
# cannot create a device, and show a useful error rather than silently disappearing.
patch_once(
    "src/NOTEMETQ.Shell/Render/Gpu.cs",
    "D3D11.D3D11CreateDevice(null, DriverType.Hardware, DeviceCreationFlags.BgraSupport, [Vortice.Direct3D.FeatureLevel.Level_11_0], out ID3D11Device? d3d).CheckError();",
    """ID3D11Device? d3d = null;
        try { D3D11.D3D11CreateDevice(null, DriverType.Hardware, DeviceCreationFlags.BgraSupport, [Vortice.Direct3D.FeatureLevel.Level_11_0], out d3d).CheckError(); }
        catch (Exception hardwareError)
        {
            try { D3D11.D3D11CreateDevice(null, DriverType.Warp, DeviceCreationFlags.BgraSupport, [Vortice.Direct3D.FeatureLevel.Level_11_0], out d3d).CheckError(); }
            catch (Exception softwareError) { throw new InvalidOperationException("NOTEMETQ could not initialize Direct3D on this PC. Update the graphics driver and Windows, then try again.", new AggregateException(hardwareError, softwareError)); }
        }"""
)
patch_once(
    "src/NOTEMETQ.Spatial/Engine.cs",
    "D3D11.D3D11CreateDevice(null, DriverType.Hardware, DeviceCreationFlags.BgraSupport, [FeatureLevel.Level_11_1, FeatureLevel.Level_11_0], out ID3D11Device? d).CheckError(); D = d!;",
    """ID3D11Device? d = null;
        try { D3D11.D3D11CreateDevice(null, DriverType.Hardware, DeviceCreationFlags.BgraSupport, [FeatureLevel.Level_11_1, FeatureLevel.Level_11_0], out d).CheckError(); }
        catch (Exception hardwareError)
        {
            try { D3D11.D3D11CreateDevice(null, DriverType.Warp, DeviceCreationFlags.BgraSupport, [FeatureLevel.Level_11_0], out d).CheckError(); }
            catch (Exception softwareError) { throw new InvalidOperationException("The NOTEMETQ graphics engine could not start. Check the graphics driver or Windows graphics components.", new AggregateException(hardwareError, softwareError)); }
        }
        D = d!;"""
)
patch_once(
    "src/NOTEMETQ.Spatial/App.cs",
    "_thread.Start(); ready.Wait(); if (_eye == null) throw new InvalidOperationException(\"The graphics device could not be started.\");",
    "_thread.Start(); if (!ready.Wait(TimeSpan.FromSeconds(20))) throw new TimeoutException(\"NOTEMETQ graphics startup timed out after 20 seconds. Check spatial.log in %LOCALAPPDATA%\\\\NOTEMETQ\\\\Logs.\"); if (_eye == null) throw new InvalidOperationException(\"The graphics device could not be started. Check spatial.log in %LOCALAPPDATA%\\\\NOTEMETQ\\\\Logs.\");"
)
patch_once(
    "src/NOTEMETQ.Spatial/Log.cs",
    'static readonly string At = Path.Combine(AppContext.BaseDirectory, "spatial.log");',
    'static readonly string At = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NOTEMETQ", "Logs", "spatial.log");'
)
patch_once(
    "src/NOTEMETQ.Spatial/Log.cs",
    "try { if (File.Exists(At) && new FileInfo(At).Length > 1_000_000) File.Delete(At); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }",
    "try { Directory.CreateDirectory(Path.GetDirectoryName(At)!); if (File.Exists(At) && new FileInfo(At).Length > 1_000_000) File.Delete(At); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }"
)
print("Applied Direct3D hardware/software fallback, bounded graphics startup, and per-user startup logs.")

# Website account + one-time desktop session-code login.
session_source = Path("patches/SessionGate.cs")
session_target = root / "src/NOTEMETQ.Spatial/Identity/SessionGate.cs"
session_target.parent.mkdir(parents=True, exist_ok=True)
shutil.copy2(session_source, session_target)
patch_once(
    "src/NOTEMETQ.Spatial/NOTEMETQ.Spatial.csproj",
    '<PackageReference Include="QRCoder" Version="1.*" />',
    '<PackageReference Include="QRCoder" Version="1.*" />\n    <PackageReference Include="System.Security.Cryptography.ProtectedData" Version="10.*" />'
)
app = root / "src/NOTEMETQ.Spatial/App.cs"
app_text = app.read_text(encoding="utf-8")
old_gate = "if (!args.Any(a => !a.StartsWith('-')) && !CardWizard.EnsureCreated()) return 0;"
new_gate = "if (!args.Any(a => !a.StartsWith('-')) && !SessionGate.EnsureAuthenticated()) return 0;\n            if (!args.Any(a => !a.StartsWith('-')) && !CardWizard.EnsureCreated()) return 0;"
if old_gate not in app_text:
    raise SystemExit("Could not find the first-launch card wizard gate for session login.")
app_text = app_text.replace(old_gate, new_gate, 1)
app.write_text(app_text, encoding="utf-8")
print("Applied website session-code login and DPAPI-protected desktop session storage.")

# Circle to Search: drag-select a screen region, OCR it locally, then ask NOTEMETQ to identify or research it.
circle_source = Path("patches/CircleSelectionWindow.cs")
circle_target = root / "src/NOTEMETQ.Spatial/CircleSelectionWindow.cs"
shutil.copy2(circle_source, circle_target)

patch_once(
    "src/NOTEMETQ.Spatial/App.cs",
    'static readonly (int Id, uint Vk, string Name)[] Keys = [(1, \'V\', "V"), (2, \'X\', "X"), (3, \'P\', "P"), (4, \'Y\', "Y"), (5, \'N\', "N"), (6, \'H\', "H")];',
    'static readonly (int Id, uint Vk, string Name)[] Keys = [(1, \'V\', "V"), (2, \'X\', "X"), (3, \'P\', "P"), (4, \'Y\', "Y"), (5, \'N\', "N"), (6, \'H\', "H"), (9, \'S\', "S")];'
)
patch_once(
    "src/NOTEMETQ.Spatial/App.cs",
    '6 => "hud", 7 or 8 => "type", _ => "stop"',
    '6 => "hud", 7 or 8 => "type", 9 => "circle.search", _ => "stop"'
)
patch_once(
    "src/NOTEMETQ.Spatial/Acts.cs",
    '            case "type": TypeLine(); break;',
    '''            case "type": TypeLine(); break;
            case "circle.search":
                if (!_online) return "the core isn't connected";
                Ui(() =>
                {
                    using var picker = new CircleSelectionWindow();
                    if (picker.ShowDialog() == System.Windows.Forms.DialogResult.OK && picker.Selection is { } area)
                        _ = Send("circle.search", new { x = area.X, y = area.Y, w = area.Width, h = area.Height });
                });
                break;'''
)
patch_once(
    "src/NOTEMETQ.Hands/Eyes.cs",
    '''        return [.. r.Lines.SelectMany((l, i) => l.Words.Select(x => new Word(x.Text, b.Left + (int)x.BoundingRect.X, b.Top + (int)x.BoundingRect.Y, (int)x.BoundingRect.Width, (int)x.BoundingRect.Height, i)))];
    }
}''',
    '''        return [.. r.Lines.SelectMany((l, i) => l.Words.Select(x => new Word(x.Text, b.Left + (int)x.BoundingRect.X, b.Top + (int)x.BoundingRect.Y, (int)x.BoundingRect.Width, (int)x.BoundingRect.Height, i)))];
    }

    /// <summary>Reads only the region the owner deliberately selected; the pixels are not saved.</summary>
    public static async Task<string> ReadRegion(int x, int y, int w, int h)
    {
        if (w < 12 || h < 12 || w > 12000 || h > 12000 || (long)w * h > 40_000_000)
            throw new ArgumentException("Select a smaller screen area.");
        var words = await Read(new Box { Left = x, Top = y, Right = x + w, Bottom = y + h });
        return string.Join(Environment.NewLine, words.GroupBy(a => a.Line).OrderBy(g => g.Key).Select(g => string.Join(" ", g.Select(a => a.Text))));
    }
}'''
)
patch_once(
    "src/NOTEMETQ.Service/Program.cs",
    '        k.On("ask", async a => await k.Assistant.Ask(a.Str("text") ?? throw new ArgumentException("Say what you need."), a.Str("via") ?? "typed", a.Bool("speak") != false));',
    '''        k.On("ask", async a => await k.Assistant.Ask(a.Str("text") ?? throw new ArgumentException("Say what you need."), a.Str("via") ?? "typed", a.Bool("speak") != false));
        k.On("circle.search", async a =>
        {
            try
            {
                var text = await Ocr.ReadRegion((int)(a.Num("x") ?? 0), (int)(a.Num("y") ?? 0), (int)(a.Num("w") ?? 0), (int)(a.Num("h") ?? 0));
                if (string.IsNullOrWhiteSpace(text))
                {
                    k.Show(new("notice", [new Notice("I couldn't read text in that selection. Try circling a larger area with readable text.", "warn")], null, 8));
                    return Done;
                }
                await k.Assistant.Ask("The owner used Circle to Search on a selected screen region. Identify the subject and help research or explain it. OCR text from the selected region:\\n" + text, "screen", true);
                return Done;
            }
            catch (Exception e)
            {
                k.Show(new("notice", [new Notice("Circle to Search: " + e.Message, "warn")], null, 8));
                return Done;
            }
        });'''
)
print("Applied Ctrl+Alt+S Circle to Search with local region OCR.")

# Configure the user's local OpenAI-compatible gateway as the safe default for the Custom provider.
patch_once(
    "src/NOTEMETQ.Service/Cloud.cs",
    'settings.Get("cloud.url", "")',
    'settings.Get("cloud.url", "http://127.0.0.1:31415/v1")'
)
patch_once(
    "src/NOTEMETQ.Service/Cloud.cs",
    'p.Id == "gemini" ? settings.Get("gemini.model", "gemini-flash-latest") : "";',
    'p.Id == "gemini" ? settings.Get("gemini.model", "gemini-flash-latest") : p.Id == "custom" ? "auto" : "";'
)
patch_once(
    "src/NOTEMETQ.Control/Setup.cs",
    'For Ollama: http://localhost:11434/v1   For LM Studio: http://localhost:1234/v1',
    'OpenAI-compatible local gateway: http://127.0.0.1:31415/v1'
)
patch_once(
    "src/NOTEMETQ.Control/Setup.cs",
    'V("cloud.url", "")',
    'V("cloud.url", "http://127.0.0.1:31415/v1")'
)
patch_once(
    "src/NOTEMETQ.Control/Setup.cs",
    '''        var r = await Call("ai.models", new { id }); if (V("cloud.model." + id, "").Length == 0) { var best = r.Str("suggested") ?? throw new InvalidOperationException("The key works, but no suitable model is offered. Type a model name yourself."); await Call("settings.set", new { key = "cloud.model." + id, value = best }); }
        await Call("settings.set", new { key = "cloud.provider", value = id }); await Call("settings.set", new { key = "mind.cloud", value = "true" });''',
    '''        if (!(id == "custom" && V("cloud.model.custom", "auto").Length > 0))
        {
            var r = await Call("ai.models", new { id });
            if (V("cloud.model." + id, "").Length == 0)
            {
                var best = r.Str("suggested") ?? throw new InvalidOperationException("The key works, but no suitable model is offered. Type a model name yourself.");
                await Call("settings.set", new { key = "cloud.model." + id, value = best });
            }
        }
        await Call("settings.set", new { key = "cloud.provider", value = id }); await Call("settings.set", new { key = "mind.cloud", value = "true" });'''
)
print("Configured the local OpenAI-compatible gateway URL and automatic model name; credentials remain in Windows DPAPI storage.")
patch_once(
    "src/NOTEMETQ.Service/Cloud.cs",
    'Here(s.Get("cloud.url", ""))',
    'Here(s.Get("cloud.url", "http://127.0.0.1:31415/v1"))'
)
patch_once(
    "src/NOTEMETQ.Control/Setup.cs",
    'Keys("Ctrl+Alt+H", "Open or close the cockpit.")',
    'Keys("Ctrl+Alt+H", "Open or close the cockpit."), Keys("Ctrl+Alt+S", "Circle a screen area and ask NOTEMETQ to search its text.")'
)

# Make fatal startup errors visible to the owner, with the exact per-user log path.
patch_once(
    "src/NOTEMETQ.Spatial/App.cs",
    '        catch (Exception e) { Log.Error("fatal", e); return 1; }',
    '''        catch (Exception e)
        {
            Log.Error("fatal", e);
            try
            {
                var log = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NOTEMETQ", "Logs", "spatial.log");
                System.Windows.Forms.MessageBox.Show("NOTEMETQ could not start.\\n\\n" + e.Message + "\\n\\nStartup details: " + log, "NOTEMETQ startup error", System.Windows.Forms.MessageBoxButtons.OK, System.Windows.Forms.MessageBoxIcon.Error);
            }
            catch { }
            return 1;
        }'''
)


# Open the full-screen cockpit on every normal launch, not the compact floating-orb resting view.
patch_once(
    "src/NOTEMETQ.Spatial/App.cs",
    'Draw(() => { if (args.Contains("--quiet-start")) { _greeted = true; _eye.Boot(null); _eye.Skip(); } else Boot(); });',
    'Draw(() => { if (!_rest) Hud(true); if (args.Contains("--quiet-start")) { _greeted = true; _eye.Boot(null); _eye.Skip(); } else Boot(); });'
)
